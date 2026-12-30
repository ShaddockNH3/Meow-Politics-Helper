package sync

import (
	"context"
	"crypto/ecdh"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/cloudwego/hertz/pkg/common/hlog"

	"quiz/internal/biz/model"
	"quiz/internal/biz/repo"
)

const (
	syncStateFileName  = "sync_state.json"
	maxAppliedStatOps  = 5000
	snapshotEveryOps   = 200
)

type pendingHostPair struct {
	VaultID string
	Eph     *EphemeralKeyPair
}

type pendingGuestPair struct {
	ServerURL  string
	DeviceID   string
	DeviceName string
	Eph        *EphemeralKeyPair
}

// SyncManager 为本地 Hertz 服务端提供按 user_id 隔离的 E2EE 多端同步与题库分享码能力。
type SyncManager struct {
	store            *repo.FileStore
	banks            *repo.BankRepo
	records          *repo.RecordRepo
	defaultServerURL string
	client           *httpClient

	mu           sync.Mutex
	states       map[string]*SyncState
	phase        map[string]string
	hostPairs       map[string]*pendingHostPair
	guestPairs      map[string]*pendingGuestPair
	lastInitialSnap map[string]*SyncSnapshotPayload
	pushTimers      map[string]*time.Timer
	stopCh       chan struct{}
	stopOnce     sync.Once
}

// NewManager 创建本地同步管理器。
func NewManager(store *repo.FileStore, banks *repo.BankRepo, records *repo.RecordRepo, defaultServerURL string) *SyncManager {
	return &SyncManager{
		store:            store,
		banks:            banks,
		records:          records,
		defaultServerURL: normalizeURL(defaultServerURL),
		client:           newHTTPClient(),
		states:           make(map[string]*SyncState),
		phase:            make(map[string]string),
		hostPairs:        make(map[string]*pendingHostPair),
		guestPairs:       make(map[string]*pendingGuestPair),
		lastInitialSnap:  make(map[string]*SyncSnapshotPayload),
		pushTimers:       make(map[string]*time.Timer),
		stopCh:           make(chan struct{}),
	}
}

// StartBackground 扫描已有开启同步的用户并启动周期性增量拉取协程。
func (m *SyncManager) StartBackground(interval time.Duration) {
	if interval <= 0 {
		interval = 15 * time.Second
	}
	go func() {
		// 启动后扫描已有 user_data/<user_id>/sync_state.json
		m.discoverEnabledUsers()
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-m.stopCh:
				return
			case <-ticker.C:
				m.mu.Lock()
				userIDs := make([]string, 0, len(m.states))
				for uid, st := range m.states {
					if st != nil && st.Enabled {
						userIDs = append(userIDs, uid)
					}
				}
				m.mu.Unlock()
				for _, uid := range userIDs {
					_, _ = m.SyncNow(context.Background(), uid)
				}
			}
		}
	}()
}

// Stop 优雅关闭后台同步协程。
func (m *SyncManager) Stop() {
	m.stopOnce.Do(func() { close(m.stopCh) })
}

func (m *SyncManager) discoverEnabledUsers() {
	entries, err := os.ReadDir(m.store.BaseDir())
	if err != nil {
		return
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		uid := entry.Name()
		if model.ValidateUserID(uid) != nil {
			continue
		}
		statePath := filepath.Join(m.store.BaseDir(), uid, syncStateFileName)
		if _, err := os.Stat(statePath); err == nil {
			_, _ = m.loadState(uid)
		}
	}
}

func defaultDeviceName() string {
	host, err := os.Hostname()
	if err == nil && strings.TrimSpace(host) != "" {
		host = strings.TrimSuffix(strings.TrimSpace(host), ".local")
		return host + " · 本地服务"
	}
	return fmt.Sprintf("%s · 本地服务", runtime.GOOS)
}

func newEmptyState() *SyncState {
	return &SyncState{
		Scopes:              DefaultScopePrefs(),
		Outbox:              []OutboxItem{},
		AppliedStatOps:      []string{},
		IncorrectTimestamps: make(map[string]int64),
		IncorrectTombstones: make(map[string]int64),
		BankTombstones:      make(map[string]int64),
		SessionSavedAtMap:   make(map[string]int64),
		SessionsCache:       make(map[string]json.RawMessage),
	}
}

func ensureStateMaps(st *SyncState) {
	if st.IncorrectTimestamps == nil {
		st.IncorrectTimestamps = make(map[string]int64)
	}
	if st.IncorrectTombstones == nil {
		st.IncorrectTombstones = make(map[string]int64)
	}
	if st.BankTombstones == nil {
		st.BankTombstones = make(map[string]int64)
	}
	if st.SessionSavedAtMap == nil {
		st.SessionSavedAtMap = make(map[string]int64)
	}
	if st.SessionsCache == nil {
		st.SessionsCache = make(map[string]json.RawMessage)
	}
	if st.Outbox == nil {
		st.Outbox = []OutboxItem{}
	}
	if st.AppliedStatOps == nil {
		st.AppliedStatOps = []string{}
	}
}

func (m *SyncManager) loadState(userID string) (*SyncState, error) {
	m.mu.Lock()
	if st, ok := m.states[userID]; ok {
		ensureStateMaps(st)
		m.mu.Unlock()
		return st, nil
	}
	m.mu.Unlock()

	st := newEmptyState()
	if err := m.store.LoadJSON(userID, "", syncStateFileName, st); err != nil {
		return nil, err
	}
	ensureStateMaps(st)
	if st.DeviceName == "" {
		st.DeviceName = defaultDeviceName()
	}

	m.mu.Lock()
	m.states[userID] = st
	m.mu.Unlock()
	return st, nil
}

func (m *SyncManager) saveState(userID string, st *SyncState) error {
	ensureStateMaps(st)
	return m.store.SaveJSON(userID, "", syncStateFileName, st)
}

func incorrectKey(course, chapter, qNum string) string {
	return course + "\x00" + chapter + "\x00" + qNum
}

func parseTimeMs(raw string) int64 {
	if raw == "" {
		return 0
	}
	if t, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return t.UnixMilli()
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t.UnixMilli()
	}
	return 0
}

func (m *SyncManager) effectiveServerURL(explicit, stateURL string) string {
	if u := normalizeURL(explicit); u != "" {
		return u
	}
	if u := normalizeURL(stateURL); u != "" {
		return u
	}
	return m.defaultServerURL
}

func (m *SyncManager) buildStatus(userID string, st *SyncState, devices []DeviceInfo) *StatusSnapshot {
	phase := "disabled"
	if st.Enabled {
		m.mu.Lock()
		p := m.phase[userID]
		m.mu.Unlock()
		if p != "" {
			phase = p
		} else if st.LastError != "" {
			phase = "error"
		} else {
			phase = "idle"
		}
	}
	if devices == nil {
		devices = []DeviceInfo{}
	}
	return &StatusSnapshot{
		Enabled:          st.Enabled,
		Phase:            phase,
		ServerURL:        m.effectiveServerURL("", st.ServerURL),
		DefaultServerURL: m.defaultServerURL,
		DeviceID:         st.DeviceID,
		DeviceName:       st.DeviceName,
		DeviceCount:      len(devices),
		PendingCount:     len(st.Outbox),
		LastSyncAt:       st.LastSyncAt,
		LastError:        st.LastError,
		Scopes:           st.Scopes,
		Devices:          devices,
	}
}

// GetStatus 返回指定用户的同步状态快照（含云端设备列表尽力拉取）。
func (m *SyncManager) GetStatus(ctx context.Context, userID string) (*StatusSnapshot, error) {
	st, err := m.loadState(userID)
	if err != nil {
		return nil, err
	}
	var devices []DeviceInfo
	if st.Enabled && st.ServerURL != "" && st.DeviceToken != "" {
		if list, err := m.client.ListDevices(ctx, st.ServerURL, st.DeviceToken, st.VaultID); err == nil {
			devices = list
		}
	}
	return m.buildStatus(userID, st, devices), nil
}

// TestConnection 实时探测目标同步服务延迟。
func (m *SyncManager) TestConnection(ctx context.Context, serverURL string) ConnectionTestResult {
	target := m.effectiveServerURL(serverURL, "")
	if target == "" {
		return ConnectionTestResult{OK: false, Error: "请先输入同步服务地址"}
	}
	return m.client.TestHealth(ctx, target)
}

// CreateVault 为指定本地用户创建全新的零知识 E2EE 同步空间并上传基线快照。
func (m *SyncManager) CreateVault(ctx context.Context, userID, serverURL, deviceName string) (*StatusSnapshot, error) {
	targetURL := m.effectiveServerURL(serverURL, "")
	if targetURL == "" {
		return nil, model.BadRequest("请先填写同步服务地址（Cloudflare Worker URL）")
	}
	vaultID, err := GenerateVaultID()
	if err != nil {
		return nil, model.InternalError("生成同步空间 ID 失败", err)
	}
	vaultKey, err := GenerateVaultKey()
	if err != nil {
		return nil, model.InternalError("生成加密密钥失败", err)
	}
	deviceID, err := GenerateVaultID()
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(deviceName)
	if name == "" {
		name = defaultDeviceName()
	}
	authProof, err := ComputeAuthProof(vaultID, vaultKey)
	if err != nil {
		return nil, err
	}

	resp, err := m.client.CreateVault(ctx, targetURL, vaultID, authProof, deviceID, name)
	if err != nil {
		return nil, model.BadRequest(err.Error())
	}

	st := newEmptyState()
	st.Enabled = true
	st.ServerURL = targetURL
	st.VaultID = resp.VaultID
	st.VaultKey = vaultKey
	st.DeviceID = resp.DeviceID
	st.DeviceName = name
	st.DeviceToken = resp.DeviceToken
	st.LastSeq = 0

	m.mu.Lock()
	m.states[userID] = st
	m.phase[userID] = "idle"
	m.mu.Unlock()
	if err := m.saveState(userID, st); err != nil {
		return nil, model.InternalError("保存同步状态失败", err)
	}

	if err := m.uploadSnapshot(ctx, userID, st, 0); err != nil {
		hlog.Warnf("用户 %s 上传初始同步快照失败: %v", userID, err)
	}
	return m.GetStatus(ctx, userID)
}

// RecoverWithCode 凭 MEOW1- 恢复码恢复接入云端同步空间。
func (m *SyncManager) RecoverWithCode(ctx context.Context, userID, recoveryCode, serverURL, deviceName string) (*StatusSnapshot, error) {
	vaultID, vaultKey, err := DecodeRecoveryCode(recoveryCode)
	if err != nil {
		return nil, model.BadRequest(err.Error())
	}
	stOld, _ := m.loadState(userID)
	targetURL := m.effectiveServerURL(serverURL, stOld.ServerURL)
	if targetURL == "" {
		return nil, model.BadRequest("请先填写同步服务地址")
	}
	deviceID, err := GenerateVaultID()
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(deviceName)
	if name == "" {
		name = defaultDeviceName()
	}
	authProof, err := ComputeAuthProof(vaultID, vaultKey)
	if err != nil {
		return nil, err
	}

	resp, err := m.client.RecoverVault(ctx, targetURL, vaultID, authProof, deviceID, name)
	if err != nil {
		return nil, model.BadRequest(err.Error())
	}

	st := newEmptyState()
	st.Enabled = true
	st.ServerURL = targetURL
	st.VaultID = resp.VaultID
	st.VaultKey = vaultKey
	st.DeviceID = resp.DeviceID
	st.DeviceName = name
	st.DeviceToken = resp.DeviceToken

	preLocal := m.capturePreLocalData(userID)
	m.mu.Lock()
	m.states[userID] = st
	delete(m.lastInitialSnap, userID)
	m.mu.Unlock()
	if err := m.saveState(userID, st); err != nil {
		return nil, err
	}
	if _, err := m.SyncNow(ctx, userID); err != nil {
		return nil, err
	}
	m.reconcileAndPushPreLocal(ctx, userID, preLocal)
	return m.GetStatus(ctx, userID)
}

// UpdateConfig 更新同步服务地址或分项开关。
func (m *SyncManager) UpdateConfig(ctx context.Context, userID, serverURL string, scopes *SyncScopePrefs) (*StatusSnapshot, error) {
	st, err := m.loadState(userID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(serverURL) != "" {
		st.ServerURL = normalizeURL(serverURL)
	}
	if scopes != nil {
		st.Scopes = *scopes
	}
	if err := m.saveState(userID, st); err != nil {
		return nil, err
	}
	return m.GetStatus(ctx, userID)
}

// Disable 退出当前用户的同步空间（保留全部本地题库与错题数据）。
func (m *SyncManager) Disable(userID string) (*StatusSnapshot, error) {
	st := newEmptyState()
	m.mu.Lock()
	m.states[userID] = st
	delete(m.phase, userID)
	if t := m.pushTimers[userID]; t != nil {
		t.Stop()
		delete(m.pushTimers, userID)
	}
	m.mu.Unlock()
	if err := m.saveState(userID, st); err != nil {
		return nil, err
	}
	return m.buildStatus(userID, st, nil), nil
}

// GetRecoveryCode 生成当前同步空间的恢复码。
func (m *SyncManager) GetRecoveryCode(userID string) (string, error) {
	st, err := m.loadState(userID)
	if err != nil {
		return "", err
	}
	if !st.Enabled {
		return "", model.BadRequest("尚未开启同步")
	}
	code, err := EncodeRecoveryCode(st.VaultID, st.VaultKey)
	if err != nil {
		return "", model.InternalError("生成恢复码失败", err)
	}
	return code, nil
}

// ListDevices 获取当前同步空间的设备列表。
func (m *SyncManager) ListDevices(ctx context.Context, userID string) ([]DeviceInfo, error) {
	st, err := m.loadState(userID)
	if err != nil {
		return nil, err
	}
	if !st.Enabled {
		return []DeviceInfo{}, nil
	}
	list, err := m.client.ListDevices(ctx, st.ServerURL, st.DeviceToken, st.VaultID)
	if err != nil {
		return nil, model.BadRequest(err.Error())
	}
	return list, nil
}

// RenameDevice 重命名同步空间内的设备。
func (m *SyncManager) RenameDevice(ctx context.Context, userID, targetID, name string) error {
	st, err := m.loadState(userID)
	if err != nil {
		return err
	}
	if !st.Enabled {
		return model.BadRequest("尚未开启同步")
	}
	if err := m.client.RenameDevice(ctx, st.ServerURL, st.DeviceToken, st.VaultID, targetID, name); err != nil {
		return model.BadRequest(err.Error())
	}
	if targetID == st.DeviceID {
		st.DeviceName = strings.TrimSpace(name)
		_ = m.saveState(userID, st)
	}
	return nil
}

// RevokeDevice 移除设备。
func (m *SyncManager) RevokeDevice(ctx context.Context, userID, targetID string) error {
	st, err := m.loadState(userID)
	if err != nil {
		return err
	}
	if !st.Enabled {
		return model.BadRequest("尚未开启同步")
	}
	if err := m.client.RevokeDevice(ctx, st.ServerURL, st.DeviceToken, st.VaultID, targetID); err != nil {
		return model.BadRequest(err.Error())
	}
	return nil
}

// ===== 6 位配对码握手（Host / Guest） =====

func (m *SyncManager) PairCreate(ctx context.Context, userID string) (*PairHostState, error) {
	st, err := m.loadState(userID)
	if err != nil {
		return nil, err
	}
	if !st.Enabled {
		return nil, model.BadRequest("请先开启同步")
	}
	eph, err := GenerateEphemeralECDH()
	if err != nil {
		return nil, err
	}
	code, hostSecret, exp, err := m.client.PairCreate(ctx, st.ServerURL, st.DeviceToken, st.VaultID, st.DeviceID, st.DeviceName, eph.PublicB64)
	if err != nil {
		return nil, model.BadRequest(err.Error())
	}
	m.mu.Lock()
	m.hostPairs[code] = &pendingHostPair{VaultID: st.VaultID, Eph: eph}
	m.mu.Unlock()
	return &PairHostState{
		Status:     "waiting",
		Code:       code,
		HostSecret: hostSecret,
		ExpiresAt:  exp,
	}, nil
}

func (m *SyncManager) PairStatus(ctx context.Context, userID, role, code, secret string) (any, error) {
	st, err := m.loadState(userID)
	if err != nil {
		return nil, err
	}
	serverURL := st.ServerURL
	if role == "guest" {
		m.mu.Lock()
		gp := m.guestPairs[code]
		m.mu.Unlock()
		if gp == nil {
			return &PairGuestState{Status: "expired", Code: code}, nil
		}
		serverURL = gp.ServerURL
		res, err := m.client.PairStatus(ctx, serverURL, code, "guest", secret)
		if err != nil {
			return nil, model.BadRequest(err.Error())
		}
		if res.Status == "approved" && res.SealedPayload != "" && res.GuestToken != "" {
			hostPub := res.EphPubA
			pairKey, err := DerivePairKeyBytes(gp.Eph.Private, hostPub, code)
			if err != nil {
				return nil, model.InternalError("配对密钥协商失败", err)
			}
			vID, vKey, err := UnsealPairPayload(pairKey, code, res.SealedPayload)
			if err != nil {
				return nil, model.InternalError("解密同步密钥失败", err)
			}
			next := newEmptyState()
			next.Enabled = true
			next.ServerURL = gp.ServerURL
			next.VaultID = vID
			next.VaultKey = vKey
			next.DeviceID = gp.DeviceID
			next.DeviceName = gp.DeviceName
			next.DeviceToken = res.GuestToken
			preLocal := m.capturePreLocalData(userID)
			m.mu.Lock()
			m.states[userID] = next
			delete(m.guestPairs, code)
			delete(m.lastInitialSnap, userID)
			m.mu.Unlock()
			_ = m.saveState(userID, next)
			_, _ = m.SyncNow(ctx, userID)
			m.reconcileAndPushPreLocal(ctx, userID, preLocal)
			return &PairGuestState{Status: "approved", Code: code, GuestSecret: secret}, nil
		}
		if res.Status == "rejected" || res.Status == "expired" {
			m.mu.Lock()
			delete(m.guestPairs, code)
			m.mu.Unlock()
		}
		return &PairGuestState{
			Status:         res.Status,
			Code:           code,
			GuestSecret:    secret,
			ExpiresAt:      res.ExpiresAt,
			HostDeviceName: res.HostDeviceName,
			HostPlatform:   res.HostPlatform,
		}, nil
	}

	// Host 轮询
	res, err := m.client.PairStatus(ctx, serverURL, code, "host", secret)
	if err != nil {
		return nil, model.BadRequest(err.Error())
	}
	out := &PairHostState{
		Status:          res.Status,
		Code:            code,
		HostSecret:      secret,
		ExpiresAt:       res.ExpiresAt,
		GuestDeviceID:   res.GuestDeviceID,
		GuestDeviceName: res.GuestDeviceName,
		GuestPlatform:   res.GuestPlatform,
		GuestEphPub:     res.EphPubB,
	}
	if res.Status == "claimed" && res.EphPubB != "" {
		m.mu.Lock()
		hp := m.hostPairs[code]
		m.mu.Unlock()
		if hp != nil {
			if sas, sasErr := ComputeSASCode(hp.Eph.PublicB64, res.EphPubB, code); sasErr == nil {
				out.SasCode = sas
			}
		}
	}
	return out, nil
}

func (m *SyncManager) PairApprove(ctx context.Context, userID, code, hostSecret string) error {
	st, err := m.loadState(userID)
	if err != nil {
		return err
	}
	m.mu.Lock()
	hp := m.hostPairs[code]
	m.mu.Unlock()
	if hp == nil {
		return model.BadRequest("配对会话已失效，请重新生成")
	}
	statusRes, err := m.client.PairStatus(ctx, st.ServerURL, code, "host", hostSecret)
	if err != nil {
		return model.BadRequest(err.Error())
	}
	if statusRes.Status != "claimed" || statusRes.EphPubB == "" {
		return model.BadRequest("尚无待确认的配对设备")
	}
	pairKey, err := DerivePairKeyBytes(hp.Eph.Private, statusRes.EphPubB, code)
	if err != nil {
		return err
	}
	sealed, err := SealPairPayload(pairKey, code, st.VaultID, st.VaultKey)
	if err != nil {
		return err
	}
	if err := m.client.PairApprove(ctx, st.ServerURL, st.DeviceToken, code, hostSecret, sealed); err != nil {
		return model.BadRequest(err.Error())
	}
	m.mu.Lock()
	delete(m.hostPairs, code)
	m.mu.Unlock()
	go func() {
		_ = m.uploadSnapshot(context.Background(), userID, st, st.LastSeq)
	}()
	return nil
}

func (m *SyncManager) PairReject(ctx context.Context, userID, code, hostSecret string) error {
	st, err := m.loadState(userID)
	if err != nil {
		return err
	}
	m.mu.Lock()
	delete(m.hostPairs, code)
	m.mu.Unlock()
	return m.client.PairReject(ctx, st.ServerURL, code, hostSecret)
}

func (m *SyncManager) PairClaim(ctx context.Context, userID, code, serverURL, deviceName string) (*PairGuestState, error) {
	st, _ := m.loadState(userID)
	targetURL := m.effectiveServerURL(serverURL, st.ServerURL)
	if targetURL == "" {
		return nil, model.BadRequest("请先填写同步服务地址")
	}
	cleanCode := strings.TrimSpace(code)
	eph, err := GenerateEphemeralECDH()
	if err != nil {
		return nil, err
	}
	devID := st.DeviceID
	if devID == "" {
		devID, err = GenerateVaultID()
		if err != nil {
			return nil, err
		}
	}
	name := strings.TrimSpace(deviceName)
	if name == "" {
		name = defaultDeviceName()
	}
	res, guestSecret, err := m.client.PairClaim(ctx, targetURL, cleanCode, devID, name, eph.PublicB64)
	if err != nil {
		return nil, model.BadRequest(err.Error())
	}
	sas, _ := ComputeSASCode(res.EphPubA, eph.PublicB64, cleanCode)
	m.mu.Lock()
	m.guestPairs[cleanCode] = &pendingGuestPair{
		ServerURL:  targetURL,
		DeviceID:   devID,
		DeviceName: name,
		Eph:        eph,
	}
	m.mu.Unlock()
	return &PairGuestState{
		Status:         "waiting",
		Code:           cleanCode,
		GuestSecret:    guestSecret,
		ExpiresAt:      res.ExpiresAt,
		HostDeviceName: res.HostDeviceName,
		HostPlatform:   res.HostPlatform,
		HostEphPub:     res.EphPubA,
		SasCode:        sas,
	}, nil
}

// ===== 业务写操作钩子（非侵入式追加 Outbox） =====

func (m *SyncManager) enqueue(userID, domain, action string, data any, updateMeta func(st *SyncState, opID string, now int64)) {
	st, err := m.loadState(userID)
	if err != nil || !st.Enabled {
		return
	}
	switch domain {
	case "stats", "incorrect":
		if !st.Scopes.StatsAndIncorrect {
			return
		}
	case "custom_bank":
		if !st.Scopes.CustomBanks {
			return
		}
	}
	now := time.Now().UnixMilli()
	opID := GenerateOpID()
	if updateMeta != nil {
		updateMeta(st, opID, now)
	}
	payload := SyncOpPayload{
		V:          1,
		OpID:       opID,
		Ts:         now,
		DeviceID:   st.DeviceID,
		DeviceName: st.DeviceName,
		Domain:     domain,
		Action:     action,
		Data:       data,
	}
	m.mu.Lock()
	st.Outbox = append(st.Outbox, OutboxItem{OpID: opID, Payload: payload, CreatedAt: now})
	if timer := m.pushTimers[userID]; timer != nil {
		timer.Stop()
	}
	m.pushTimers[userID] = time.AfterFunc(400*time.Millisecond, func() {
		_, _ = m.SyncNow(context.Background(), userID)
	})
	m.mu.Unlock()
	_ = m.saveState(userID, st)
}

func (m *SyncManager) OnAnswerRecorded(userID, courseKey string, q model.Question, userAnswer string, correct bool) {
	nowISO := time.Now().UTC().Format(time.RFC3339Nano)
	cDelta, eDelta := 0, 1
	if correct {
		cDelta, eDelta = 1, 0
	}
	m.enqueue(userID, "stats", "stat_delta", StatDeltaData{
		Course:         courseKey,
		Chapter:        q.OriginalChapterKey,
		QuestionNumber: q.QuestionNumber,
		CorrectDelta:   cDelta,
		ErrorDelta:     eDelta,
		LastAnswered:   nowISO,
	}, func(st *SyncState, opID string, _ int64) {
		st.AppliedStatOps = append(st.AppliedStatOps, opID)
		if len(st.AppliedStatOps) > maxAppliedStatOps {
			st.AppliedStatOps = st.AppliedStatOps[len(st.AppliedStatOps)-maxAppliedStatOps:]
		}
	})

	if !correct {
		rec := model.IncorrectQuestion{
			Course:          courseKey,
			QuestionNumber:  q.QuestionNumber,
			QuestionType:    q.QuestionType,
			QuestionText:    q.QuestionText,
			Options:         q.Options,
			CorrectAnswer:   q.CorrectAnswer,
			OriginalChapter: q.OriginalChapterKey,
			UserAnswer:      userAnswer,
			Timestamp:       time.Now().UTC(),
		}
		m.enqueue(userID, "incorrect", "incorrect_upsert", IncorrectUpsertData{
			Course:    courseKey,
			Record:    rec,
			UpdatedAt: time.Now().UnixMilli(),
		}, func(st *SyncState, _ string, now int64) {
			st.IncorrectTimestamps[incorrectKey(courseKey, q.OriginalChapterKey, q.QuestionNumber)] = now
		})
	}
}

func (m *SyncManager) OnIncorrectDeleted(userID, courseKey, chapterKey, qNumber string) {
	m.enqueue(userID, "incorrect", "incorrect_delete", IncorrectDeleteData{
		Course:          courseKey,
		OriginalChapter: chapterKey,
		QuestionNumber:  qNumber,
		DeletedAt:       time.Now().UnixMilli(),
	}, func(st *SyncState, _ string, now int64) {
		st.IncorrectTombstones[incorrectKey(courseKey, chapterKey, qNumber)] = now
	})
}

func (m *SyncManager) OnUserDataCleared(userID string) {
	m.enqueue(userID, "incorrect", "incorrect_clear", IncorrectClearData{
		ClearedAt: time.Now().UnixMilli(),
	}, func(st *SyncState, _ string, now int64) {
		st.LastClearAt = now
	})
}

func (m *SyncManager) OnCustomBankSaved(userID, courseKey string, meta model.BankMeta, chapters map[string][]model.Question, baseUpdatedAt int64) {
	updatedAt := parseTimeMs(meta.UpdatedAt)
	if updatedAt == 0 {
		updatedAt = time.Now().UnixMilli()
	}
	m.enqueue(userID, "custom_bank", "bank_upsert", BankUpsertData{
		CourseKey:     courseKey,
		Meta:          meta,
		Chapters:      chapters,
		UpdatedAt:     updatedAt,
		BaseUpdatedAt: baseUpdatedAt,
	}, nil)
}

func (m *SyncManager) OnCustomBankDeleted(userID, courseKey string) {
	m.enqueue(userID, "custom_bank", "bank_delete", BankDeleteData{
		CourseKey: courseKey,
		DeletedAt: time.Now().UnixMilli(),
	}, func(st *SyncState, _ string, now int64) {
		st.BankTombstones[courseKey] = now
	})
}

// ===== 核心推拉同步与确定性合并 =====

func (m *SyncManager) uploadSnapshot(ctx context.Context, userID string, st *SyncState, baseSeq int64) error {
	stats, _ := m.records.LoadStatsSnapshot(userID)
	incorrectBooks, _ := m.records.ListAllIncorrectBooks(userID)
	customPayloads, _ := m.banks.ListCustomPayloadsForSync(userID)
	customMap := make(map[string]SnapshotCustomBank, len(customPayloads))
	for k, p := range customPayloads {
		customMap[k] = SnapshotCustomBank{Meta: p.Meta, Chapters: p.Chapters}
	}

	snap := SyncSnapshotPayload{
		V:                   1,
		GeneratedAt:         time.Now().UnixMilli(),
		Stats:               stats,
		AppliedStatOps:      st.AppliedStatOps,
		IncorrectBooks:      incorrectBooks,
		IncorrectTimestamps: st.IncorrectTimestamps,
		IncorrectTombstones: st.IncorrectTombstones,
		CustomBanks:         customMap,
		BankTombstones:      st.BankTombstones,
		Session:             st.SessionCache,
		Sessions:            st.SessionsCache,
	}
	if len(st.PrefsCache) > 0 {
		snap.Prefs = &struct {
			Value     json.RawMessage `json:"value"`
			UpdatedAt int64           `json:"updated_at"`
		}{Value: st.PrefsCache, UpdatedAt: st.PrefsUpdatedAt}
	}
	if len(st.ShortcutsCache) > 0 {
		snap.Shortcuts = &struct {
			Value     json.RawMessage `json:"value"`
			UpdatedAt int64           `json:"updated_at"`
		}{Value: st.ShortcutsCache, UpdatedAt: st.ShortcutsUpdatedAt}
	}
	cipherText, err := EncryptVaultData(st.VaultID, st.VaultKey, snap)
	if err != nil {
		return err
	}
	if err := m.client.SaveSnapshot(ctx, st.ServerURL, st.DeviceToken, st.VaultID, baseSeq, cipherText); err != nil {
		return err
	}
	st.OpsSinceSnapshot = 0
	return m.saveState(userID, st)
}

func (m *SyncManager) SyncNow(ctx context.Context, userID string) (*StatusSnapshot, error) {
	st, err := m.loadState(userID)
	if err != nil {
		return nil, err
	}
	if !st.Enabled {
		return m.buildStatus(userID, st, nil), nil
	}

	m.mu.Lock()
	if m.phase[userID] == "syncing" {
		m.mu.Unlock()
		return m.buildStatus(userID, st, nil), nil
	}
	m.phase[userID] = "syncing"
	m.mu.Unlock()

	defer func() {
		m.mu.Lock()
		if st.LastError != "" {
			m.phase[userID] = "error"
		} else {
			m.phase[userID] = "idle"
		}
		m.mu.Unlock()
	}()

	// 1. 循环分批推送 Outbox（避免长离线后只推前 50 条）
	for len(st.Outbox) > 0 {
		batch := st.Outbox
		if len(batch) > 50 {
			batch = batch[:50]
		}
		encOps := make([]incomingOp, 0, len(batch))
		pushedIDs := make(map[string]bool, len(batch))
		for _, item := range batch {
			ct, encErr := EncryptVaultData(st.VaultID, st.VaultKey, item.Payload)
			if encErr != nil {
				st.LastError = encErr.Error()
				_ = m.saveState(userID, st)
				return m.buildStatus(userID, st, nil), encErr
			}
			encOps = append(encOps, incomingOp{OpID: item.OpID, DeviceID: st.DeviceID, Ciphertext: ct})
			pushedIDs[item.OpID] = true
		}
		pushResp, pushErr := m.client.PushOps(ctx, st.ServerURL, st.DeviceToken, st.VaultID, encOps)
		if pushErr != nil {
			st.LastError = pushErr.Error()
			_ = m.saveState(userID, st)
			return m.buildStatus(userID, st, nil), nil
		}
		remaining := make([]OutboxItem, 0, len(st.Outbox))
		for _, item := range st.Outbox {
			if !pushedIDs[item.OpID] {
				remaining = append(remaining, item)
			}
		}
		st.Outbox = remaining
		st.OpsSinceSnapshot += pushResp.Accepted
	}

	// 2. 拉取快照与增量 Op
	hasMore := true
	for hasMore {
		pull, pullErr := m.client.PullOps(ctx, st.ServerURL, st.DeviceToken, st.VaultID, st.LastSeq)
		if pullErr != nil {
			var ae *apiError
			if errors.As(pullErr, &ae) && ae.Status == 401 {
				st.LastError = "该设备已被移出同步空间，请重新配对或恢复"
			} else {
				st.LastError = pullErr.Error()
			}
			_ = m.saveState(userID, st)
			return m.buildStatus(userID, st, nil), nil
		}

		if pull.Snapshot != nil && st.LastSeq == 0 {
			var snap SyncSnapshotPayload
			if decErr := DecryptVaultData(st.VaultID, st.VaultKey, pull.Snapshot.Ciphertext, &snap); decErr == nil {
				m.mu.Lock()
				snapCopy := snap
				m.lastInitialSnap[userID] = &snapCopy
				m.mu.Unlock()
				m.applySnapshot(userID, st, &snap)
				if pull.Snapshot.BaseSeq > st.LastSeq {
					st.LastSeq = pull.Snapshot.BaseSeq
				}
			}
		}

		for _, row := range pull.Ops {
			if row.Seq > st.LastSeq {
				st.LastSeq = row.Seq
			}
			if row.DeviceID == st.DeviceID {
				continue
			}
			var op RawSyncOpPayload
			if decErr := DecryptVaultData(st.VaultID, st.VaultKey, row.Ciphertext, &op); decErr != nil {
				hlog.Warnf("用户 %s 解密远端同步 op %s 失败: %v", userID, row.OpID, decErr)
				continue
			}
			m.applyOp(userID, st, &op)
		}
		st.OpsSinceSnapshot += len(pull.Ops)
		hasMore = pull.HasMore
	}

	st.LastError = ""
	st.LastSyncAt = time.Now().UnixMilli()
	_ = m.saveState(userID, st)

	if st.OpsSinceSnapshot >= snapshotEveryOps {
		_ = m.uploadSnapshot(ctx, userID, st, st.LastSeq)
	}
	return m.GetStatus(ctx, userID)
}

func (m *SyncManager) applySnapshot(userID string, st *SyncState, snap *SyncSnapshotPayload) {
	if st.Scopes.StatsAndIncorrect {
		if len(snap.Stats) > 0 {
			_ = m.records.MergeStatsFromSnapshot(userID, snap.Stats)
		}
		appliedSet := make(map[string]bool, len(st.AppliedStatOps))
		for _, id := range st.AppliedStatOps {
			appliedSet[id] = true
		}
		for _, id := range snap.AppliedStatOps {
			if !appliedSet[id] {
				appliedSet[id] = true
				st.AppliedStatOps = append(st.AppliedStatOps, id)
			}
		}
		for k, ts := range snap.IncorrectTombstones {
			if ts > st.IncorrectTombstones[k] {
				st.IncorrectTombstones[k] = ts
			}
		}
		for k, ts := range snap.IncorrectTimestamps {
			if ts > st.IncorrectTimestamps[k] {
				st.IncorrectTimestamps[k] = ts
			}
		}
		for course, book := range snap.IncorrectBooks {
			for _, rec := range book {
				key := incorrectKey(course, rec.OriginalChapter, rec.QuestionNumber)
				tomb := st.IncorrectTombstones[key]
				up := snap.IncorrectTimestamps[key]
				if up == 0 {
					up = rec.Timestamp.UnixMilli()
				}
				if tomb > 0 && tomb >= up {
					continue
				}
				_, _ = m.records.UpsertIncorrectFromSync(userID, course, rec)
			}
		}
		for key, tomb := range st.IncorrectTombstones {
			if tomb <= 0 {
				continue
			}
			up := st.IncorrectTimestamps[key]
			if tomb >= up {
				parts := strings.SplitN(key, "\x00", 3)
				if len(parts) == 3 {
					_, _ = m.records.DeleteIncorrectFromSync(userID, parts[0], parts[1], parts[2])
				}
			}
		}
	}

	if st.Scopes.CustomBanks {
		for k, ts := range snap.BankTombstones {
			if ts > st.BankTombstones[k] {
				st.BankTombstones[k] = ts
			}
		}
		for key, bank := range snap.CustomBanks {
			remoteTs := parseTimeMs(bank.Meta.UpdatedAt)
			if st.BankTombstones[key] > 0 && st.BankTombstones[key] >= remoteTs {
				continue
			}
			local, err := m.banks.LoadCustomPayload(userID, key)
			localTs := int64(0)
			if err == nil && local != nil {
				localTs = parseTimeMs(local.Meta.UpdatedAt)
			}
			if local == nil || remoteTs > localTs {
				_, _ = m.banks.SaveCustomPayload(userID, key, &model.CustomBankPayload{
					Meta:     bank.Meta,
					Chapters: bank.Chapters,
				})
			}
		}
	}

	if st.Scopes.Session {
		ensureStateMaps(st)
		remoteMap := make(map[string]json.RawMessage, len(snap.Sessions)+1)
		for k, raw := range snap.Sessions {
			remoteMap[k] = raw
		}
		if len(snap.Session) > 0 && string(snap.Session) != "null" {
			var meta struct {
				Course  string `json:"course"`
				SavedAt int64  `json:"savedAt"`
			}
			if json.Unmarshal(snap.Session, &meta) == nil && meta.Course != "" {
				if _, ok := remoteMap[meta.Course]; !ok {
					remoteMap[meta.Course] = snap.Session
				}
			}
		}
		for courseKey, raw := range remoteMap {
			var meta struct {
				SavedAt int64 `json:"savedAt"`
			}
			if json.Unmarshal(raw, &meta) != nil {
				continue
			}
			if meta.SavedAt > st.SessionSavedAtMap[courseKey] {
				st.SessionSavedAtMap[courseKey] = meta.SavedAt
				st.SessionsCache[courseKey] = raw
			}
			if meta.SavedAt > st.SessionSavedAt {
				st.SessionSavedAt = meta.SavedAt
				st.SessionCache = raw
			}
		}
	}
}

type preLocalData struct {
	stats          map[string]model.QuestionStat
	incorrectBooks map[string][]model.IncorrectQuestion
	customBanks    map[string]*model.CustomBankPayload
}

func (m *SyncManager) capturePreLocalData(userID string) preLocalData {
	stats, _ := m.records.LoadStatsSnapshot(userID)
	incorrectBooks, _ := m.records.ListAllIncorrectBooks(userID)
	customBanks, _ := m.banks.ListCustomPayloadsForSync(userID)
	return preLocalData{
		stats:          stats,
		incorrectBooks: incorrectBooks,
		customBanks:    customBanks,
	}
}

// reconcileAndPushPreLocal 在 Guest 首次配对或恢复接入拉取远端快照后，将本机原有但云端缺失的数据反推回云端。
func (m *SyncManager) reconcileAndPushPreLocal(ctx context.Context, userID string, pre preLocalData) {
	st, err := m.loadState(userID)
	if err != nil || !st.Enabled {
		return
	}
	m.mu.Lock()
	remoteSnap := m.lastInitialSnap[userID]
	delete(m.lastInitialSnap, userID)
	m.mu.Unlock()

	now := time.Now().UnixMilli()
	enqueued := 0

	if st.Scopes.CustomBanks {
		for courseKey, bank := range pre.customBanks {
			if bank == nil {
				continue
			}
			localTs := parseTimeMs(bank.Meta.UpdatedAt)
			if localTs == 0 {
				localTs = now
			}
			if tomb := st.BankTombstones[courseKey]; tomb > 0 && tomb >= localTs {
				continue
			}
			var remoteTs int64
			hasRemote := false
			if remoteSnap != nil {
				if rb, ok := remoteSnap.CustomBanks[courseKey]; ok {
					hasRemote = true
					remoteTs = parseTimeMs(rb.Meta.UpdatedAt)
				}
			}
			if !hasRemote || localTs > remoteTs {
				m.enqueue(userID, "custom_bank", "bank_upsert", BankUpsertData{
					CourseKey: courseKey,
					Meta:      bank.Meta,
					Chapters:  bank.Chapters,
					UpdatedAt: localTs,
				}, nil)
				enqueued++
			}
		}
	}

	if st.Scopes.StatsAndIncorrect {
		for statKey, localStat := range pre.stats {
			var remoteC, remoteE int
			if remoteSnap != nil {
				if rs, ok := remoteSnap.Stats[statKey]; ok {
					remoteC = rs.CorrectCount
					remoteE = rs.ErrorCount
				}
			}
			dc := localStat.CorrectCount - remoteC
			de := localStat.ErrorCount - remoteE
			if dc < 0 {
				dc = 0
			}
			if de < 0 {
				de = 0
			}
			if dc > 0 || de > 0 {
				lastAns := ""
				if !localStat.LastAnswered.IsZero() {
					lastAns = localStat.LastAnswered.UTC().Format(time.RFC3339Nano)
				}
				m.enqueue(userID, "stats", "stat_delta", StatDeltaData{
					Course:         localStat.CourseKey,
					Chapter:        localStat.OriginalChapterKey,
					QuestionNumber: localStat.OriginalQuestionNumber,
					CorrectDelta:   dc,
					ErrorDelta:     de,
					LastAnswered:   lastAns,
				}, func(s *SyncState, opID string, _ int64) {
					s.AppliedStatOps = append(s.AppliedStatOps, opID)
				})
				enqueued++
			}
		}

		for course, book := range pre.incorrectBooks {
			remoteSet := make(map[string]bool)
			if remoteSnap != nil {
				for _, r := range remoteSnap.IncorrectBooks[course] {
					remoteSet[incorrectKey(course, r.OriginalChapter, r.QuestionNumber)] = true
				}
			}
			for _, rec := range book {
				k := incorrectKey(course, rec.OriginalChapter, rec.QuestionNumber)
				if remoteSet[k] {
					continue
				}
				recTs := rec.Timestamp.UnixMilli()
				if recTs <= 0 {
					recTs = now
				}
				if tomb := st.IncorrectTombstones[k]; tomb > 0 && tomb >= recTs {
					continue
				}
				if st.LastClearAt > 0 && recTs <= st.LastClearAt {
					continue
				}
				m.enqueue(userID, "incorrect", "incorrect_upsert", IncorrectUpsertData{
					Course:    course,
					Record:    rec,
					UpdatedAt: recTs,
				}, nil)
				enqueued++
			}
		}
	}

	if enqueued > 0 {
		_, _ = m.SyncNow(ctx, userID)
		if st2, loadErr := m.loadState(userID); loadErr == nil && st2.Enabled {
			_ = m.uploadSnapshot(ctx, userID, st2, st2.LastSeq)
		}
	}
}

func (m *SyncManager) applyOp(userID string, st *SyncState, op *RawSyncOpPayload) {
	switch op.Domain {
	case "stats":
		if !st.Scopes.StatsAndIncorrect || op.Action != "stat_delta" {
			return
		}
		for _, id := range st.AppliedStatOps {
			if id == op.OpID {
				return
			}
		}
		var d StatDeltaData
		if json.Unmarshal(op.Data, &d) != nil {
			return
		}
		if err := m.records.ApplyStatDelta(userID, d.Course, d.Chapter, d.QuestionNumber, d.CorrectDelta, d.ErrorDelta, d.LastAnswered); err == nil {
			st.AppliedStatOps = append(st.AppliedStatOps, op.OpID)
			if len(st.AppliedStatOps) > maxAppliedStatOps {
				st.AppliedStatOps = st.AppliedStatOps[len(st.AppliedStatOps)-maxAppliedStatOps:]
			}
		}

	case "incorrect":
		if !st.Scopes.StatsAndIncorrect {
			return
		}
		switch op.Action {
		case "incorrect_clear":
			var d IncorrectClearData
			if json.Unmarshal(op.Data, &d) == nil && d.ClearedAt > st.LastClearAt {
				st.LastClearAt = d.ClearedAt
				_ = m.records.ClearUserRecordsFromSync(userID)
			}
		case "incorrect_upsert":
			var d IncorrectUpsertData
			if json.Unmarshal(op.Data, &d) != nil {
				return
			}
			key := incorrectKey(d.Course, d.Record.OriginalChapter, d.Record.QuestionNumber)
			if d.UpdatedAt <= st.IncorrectTombstones[key] || d.UpdatedAt <= st.LastClearAt {
				return
			}
			if d.UpdatedAt > st.IncorrectTimestamps[key] {
				st.IncorrectTimestamps[key] = d.UpdatedAt
			}
			_, _ = m.records.UpsertIncorrectFromSync(userID, d.Course, d.Record)
		case "incorrect_delete":
			var d IncorrectDeleteData
			if json.Unmarshal(op.Data, &d) != nil {
				return
			}
			key := incorrectKey(d.Course, d.OriginalChapter, d.QuestionNumber)
			prevUp := st.IncorrectTimestamps[key]
			if d.DeletedAt > st.IncorrectTombstones[key] {
				st.IncorrectTombstones[key] = d.DeletedAt
			}
			if d.DeletedAt >= prevUp {
				_, _ = m.records.DeleteIncorrectFromSync(userID, d.Course, d.OriginalChapter, d.QuestionNumber)
			}
		}

	case "custom_bank":
		if !st.Scopes.CustomBanks {
			return
		}
		switch op.Action {
		case "bank_upsert":
			var d BankUpsertData
			if json.Unmarshal(op.Data, &d) != nil {
				return
			}
			if d.UpdatedAt <= st.BankTombstones[d.CourseKey] {
				return
			}
			local, err := m.banks.LoadCustomPayload(userID, d.CourseKey)
			localTs := int64(0)
			if err == nil && local != nil {
				localTs = parseTimeMs(local.Meta.UpdatedAt)
			}
			// 检测离线并发编辑：不同内容时保留冲突副本防丢题
			if local != nil && d.BaseUpdatedAt > 0 && localTs > 0 && localTs != d.BaseUpdatedAt {
				lb, _ := json.Marshal(local.Chapters)
				rb, _ := json.Marshal(d.Chapters)
				if string(lb) != string(rb) {
					minTs := localTs
					if d.UpdatedAt < minTs {
						minTs = d.UpdatedAt
					}
					conflictKey := fmt.Sprintf("%s_c%d", d.CourseKey, (minTs/1000)%100000)
					older := local
					if d.UpdatedAt < localTs {
						older = &model.CustomBankPayload{Meta: d.Meta, Chapters: d.Chapters}
					}
					if _, existsErr := m.banks.LoadCustomPayload(userID, conflictKey); existsErr != nil {
						metaCopy := older.Meta
						metaCopy.CourseKey = conflictKey
						metaCopy.CourseName = metaCopy.CourseName + "（冲突副本）"
						metaCopy.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
						_, _ = m.banks.SaveCustomPayload(userID, conflictKey, &model.CustomBankPayload{
							Meta:     metaCopy,
							Chapters: older.Chapters,
						})
					}
				}
			}
			if local == nil || d.UpdatedAt >= localTs {
				_, _ = m.banks.SaveCustomPayload(userID, d.CourseKey, &model.CustomBankPayload{
					Meta:     d.Meta,
					Chapters: d.Chapters,
				})
			}
		case "bank_delete":
			var d BankDeleteData
			if json.Unmarshal(op.Data, &d) != nil {
				return
			}
			if d.DeletedAt > st.BankTombstones[d.CourseKey] {
				st.BankTombstones[d.CourseKey] = d.DeletedAt
			}
			local, err := m.banks.LoadCustomPayload(userID, d.CourseKey)
			if err == nil && local != nil && d.DeletedAt >= parseTimeMs(local.Meta.UpdatedAt) {
				_ = m.banks.DeleteCustomBank(userID, d.CourseKey)
				_ = m.records.BackupCourseIncorrect(userID, d.CourseKey)
			}
		}

	case "session":
		var d struct {
			Course  string          `json:"course"`
			Session json.RawMessage `json:"session"`
			SavedAt int64           `json:"saved_at"`
		}
		if json.Unmarshal(op.Data, &d) == nil {
			ensureStateMaps(st)
			courseKey := d.Course
			if courseKey == "" && len(d.Session) > 0 && string(d.Session) != "null" {
				var sMeta struct {
					Course string `json:"course"`
				}
				if json.Unmarshal(d.Session, &sMeta) == nil {
					courseKey = sMeta.Course
				}
			}
			if courseKey != "" {
				if d.SavedAt > st.SessionSavedAtMap[courseKey] {
					st.SessionSavedAtMap[courseKey] = d.SavedAt
					if len(d.Session) == 0 || string(d.Session) == "null" {
						delete(st.SessionsCache, courseKey)
					} else {
						st.SessionsCache[courseKey] = d.Session
					}
				}
			}
			if d.SavedAt > st.SessionSavedAt {
				st.SessionSavedAt = d.SavedAt
				st.SessionCache = d.Session
			}
		}
	case "prefs":
		var d struct {
			Prefs     json.RawMessage `json:"prefs"`
			UpdatedAt int64           `json:"updated_at"`
		}
		if json.Unmarshal(op.Data, &d) == nil && d.UpdatedAt > st.PrefsUpdatedAt {
			st.PrefsUpdatedAt = d.UpdatedAt
			st.PrefsCache = d.Prefs
		}
	case "shortcuts":
		var d struct {
			Shortcuts json.RawMessage `json:"shortcuts"`
			UpdatedAt int64           `json:"updated_at"`
		}
		if json.Unmarshal(op.Data, &d) == nil && d.UpdatedAt > st.ShortcutsUpdatedAt {
			st.ShortcutsUpdatedAt = d.UpdatedAt
			st.ShortcutsCache = d.Shortcuts
		}
	}
}

// ===== 自定义题库 8 位只读分享码 =====

func (m *SyncManager) CreateBankShare(ctx context.Context, userID, courseKey, serverURL string, ttlHours int) (*ShareBankCreated, error) {
	st, _ := m.loadState(userID)
	targetURL := m.effectiveServerURL(serverURL, st.ServerURL)
	if targetURL == "" {
		return nil, model.BadRequest("请先填写同步服务地址")
	}
	payload, err := m.banks.LoadCustomPayload(userID, courseKey)
	if err != nil {
		return nil, err
	}
	if ttlHours != 24 {
		ttlHours = 168
	}
	res, err := m.client.CreateShare(ctx, targetURL, map[string]any{
		"meta": map[string]any{
			"course_name":   payload.Meta.CourseName,
			"chapter_names": payload.Meta.ChapterNames,
		},
		"chapters":  payload.Chapters,
		"ttl_hours": ttlHours,
	})
	if err != nil {
		return nil, model.BadRequest(err.Error())
	}
	return res, nil
}

func (m *SyncManager) PreviewBankShare(ctx context.Context, userID, code, serverURL string) (*ShareBankPreview, error) {
	st, _ := m.loadState(userID)
	targetURL := m.effectiveServerURL(serverURL, st.ServerURL)
	if targetURL == "" {
		return nil, model.BadRequest("请先填写同步服务地址")
	}
	res, err := m.client.GetShare(ctx, targetURL, code)
	if err != nil {
		return nil, model.BadRequest(err.Error())
	}
	return res, nil
}

func (m *SyncManager) ImportBankShare(ctx context.Context, userID, code, serverURL string) (courseName string, totalQuestions int, err error) {
	preview, err := m.PreviewBankShare(ctx, userID, code, serverURL)
	if err != nil {
		return "", 0, err
	}
	courseName = strings.TrimSpace(preview.Meta.CourseName)
	if courseName == "" {
		courseName = "分享题库"
	}
	courseKey := model.SanitizeCustomKey(courseName)
	if _, exists := m.banks.GetForUser(userID, courseKey); exists {
		courseKey = fmt.Sprintf("%s_%d", courseKey, time.Now().Unix()%10000)
	}
	keys := make([]string, 0, len(preview.Chapters))
	for k := range preview.Chapters {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		return model.ParseIndex(keys[i]) < model.ParseIndex(keys[j])
	})
	chapters := make(map[string][]model.Question, len(keys))
	names := make(map[string]string, len(keys))
	for idx, oldKey := range keys {
		newKey := strconv.Itoa(idx)
		cleaned, normErr := model.NormalizeQuestionList(preview.Chapters[oldKey])
		if normErr != nil {
			return "", 0, model.BadRequestf("分享题库第 %d 章数据校验未通过: %v", idx+1, normErr)
		}
		chapters[newKey] = cleaned
		totalQuestions += len(cleaned)
		if nm := strings.TrimSpace(preview.Meta.ChapterNames[oldKey]); nm != "" {
			names[newKey] = nm
		} else {
			names[newKey] = fmt.Sprintf("第 %d 章", idx+1)
		}
	}
	now := time.Now().UTC().Format(time.RFC3339)
	meta := model.BankMeta{
		CourseKey:     courseKey,
		CourseName:    courseName,
		ChapterNames:  names,
		ChapterCount:  len(chapters),
		QuestionCount: totalQuestions,
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	if _, err := m.banks.SaveCustomPayload(userID, courseKey, &model.CustomBankPayload{
		Meta:     meta,
		Chapters: chapters,
	}); err != nil {
		return "", 0, err
	}
	m.OnCustomBankSaved(userID, courseKey, meta, chapters, 0)
	return courseName, totalQuestions, nil
}

// 避免未使用 ecdh import 检查
var _ *ecdh.PrivateKey
