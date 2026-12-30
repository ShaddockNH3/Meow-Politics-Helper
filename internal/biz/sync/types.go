package sync

import (
	"encoding/json"

	"quiz/internal/biz/model"
)

// SyncScopePrefs 控制各类数据是否参与同步。
type SyncScopePrefs struct {
	StatsAndIncorrect bool `json:"statsAndIncorrect"`
	CustomBanks       bool `json:"customBanks"`
	Session           bool `json:"session"`
	Prefs             bool `json:"prefs"`
	Shortcuts         bool `json:"shortcuts"`
}

// DefaultScopePrefs 返回默认分项同步策略（快捷键默认关闭）。
func DefaultScopePrefs() SyncScopePrefs {
	return SyncScopePrefs{
		StatsAndIncorrect: true,
		CustomBanks:       true,
		Session:           true,
		Prefs:             true,
		Shortcuts:         false,
	}
}

// OutboxItem 表示本地待上传的明文操作。
type OutboxItem struct {
	OpID      string        `json:"op_id"`
	Payload   SyncOpPayload `json:"payload"`
	CreatedAt int64         `json:"created_at"`
}

// SyncState 持久化在 user_data/<user_id>/sync_state.json，不改变原有题库与错题文件结构。
type SyncState struct {
	Enabled             bool              `json:"enabled"`
	ServerURL           string            `json:"server_url"`
	VaultID             string            `json:"vault_id"`
	VaultKey            string            `json:"vault_key"`
	DeviceID            string            `json:"device_id"`
	DeviceName          string            `json:"device_name"`
	DeviceToken         string            `json:"device_token"`
	LastSeq             int64             `json:"last_seq"`
	LastSyncAt          int64             `json:"last_sync_at"`
	LastError           string            `json:"last_error,omitempty"`
	OpsSinceSnapshot    int               `json:"ops_since_snapshot"`
	Scopes              SyncScopePrefs    `json:"scopes"`
	Outbox              []OutboxItem      `json:"outbox"`
	AppliedStatOps      []string          `json:"applied_stat_ops"`
	IncorrectTimestamps map[string]int64  `json:"incorrect_timestamps"`
	IncorrectTombstones map[string]int64  `json:"incorrect_tombstones"`
	BankTombstones      map[string]int64  `json:"bank_tombstones"`
	LastClearAt         int64             `json:"last_clear_at"`
	PrefsUpdatedAt      int64             `json:"prefs_updated_at"`
	ShortcutsUpdatedAt  int64             `json:"shortcuts_updated_at"`
	SessionSavedAt      int64                       `json:"session_saved_at"`
	SessionSavedAtMap   map[string]int64            `json:"session_saved_at_map,omitempty"`
	PrefsCache          json.RawMessage             `json:"prefs_cache,omitempty"`
	ShortcutsCache      json.RawMessage             `json:"shortcuts_cache,omitempty"`
	SessionCache        json.RawMessage             `json:"session_cache,omitempty"`
	SessionsCache       map[string]json.RawMessage  `json:"sessions_cache,omitempty"`
}

// DeviceInfo 表示云端返回的关联设备摘要。
type DeviceInfo struct {
	DeviceID   string `json:"device_id"`
	Name       string `json:"name"`
	Platform   string `json:"platform"`
	CreatedAt  int64  `json:"created_at"`
	LastSeenAt int64  `json:"last_seen_at"`
	IsCurrent  bool   `json:"is_current,omitempty"`
}

// StatusSnapshot 对齐前端 SyncStatusSnapshot 契约。
type StatusSnapshot struct {
	Enabled          bool           `json:"enabled"`
	Phase            string         `json:"phase"`
	ServerURL        string         `json:"serverUrl"`
	DefaultServerURL string         `json:"defaultServerUrl,omitempty"`
	DeviceID         string         `json:"deviceId"`
	DeviceName       string         `json:"deviceName"`
	DeviceCount      int            `json:"deviceCount"`
	PendingCount     int            `json:"pendingCount"`
	LastSyncAt       int64          `json:"lastSyncAt"`
	LastError        string         `json:"lastError"`
	Scopes           SyncScopePrefs `json:"scopes"`
	Devices          []DeviceInfo   `json:"devices"`
}

// SyncOpPayload 是加密前与前端完全同构的操作载荷。
type SyncOpPayload struct {
	V          int    `json:"v"`
	OpID       string `json:"op_id"`
	Ts         int64  `json:"ts"`
	DeviceID   string `json:"device_id"`
	DeviceName string `json:"device_name"`
	Domain     string `json:"domain"`
	Action     string `json:"action"`
	Data       any    `json:"data"`
}

// RawSyncOpPayload 用于解密后按 action 二次解析 Data。
type RawSyncOpPayload struct {
	V          int             `json:"v"`
	OpID       string          `json:"op_id"`
	Ts         int64           `json:"ts"`
	DeviceID   string          `json:"device_id"`
	DeviceName string          `json:"device_name"`
	Domain     string          `json:"domain"`
	Action     string          `json:"action"`
	Data       json.RawMessage `json:"data"`
}

type StatDeltaData struct {
	Course         string `json:"course"`
	Chapter        string `json:"chapter"`
	QuestionNumber string `json:"question_number"`
	CorrectDelta   int    `json:"correct_delta"`
	ErrorDelta     int    `json:"error_delta"`
	LastAnswered   string `json:"last_answered"`
}

type IncorrectUpsertData struct {
	Course    string                  `json:"course"`
	Record    model.IncorrectQuestion `json:"record"`
	UpdatedAt int64                   `json:"updated_at"`
}

type IncorrectDeleteData struct {
	Course          string `json:"course"`
	OriginalChapter string `json:"original_chapter"`
	QuestionNumber  string `json:"question_number"`
	DeletedAt       int64  `json:"deleted_at"`
}

type IncorrectClearData struct {
	ClearedAt int64 `json:"cleared_at"`
}

type BankUpsertData struct {
	CourseKey     string                     `json:"course_key"`
	Meta          model.BankMeta             `json:"meta"`
	Chapters      map[string][]model.Question `json:"chapters"`
	UpdatedAt     int64                      `json:"updated_at"`
	BaseUpdatedAt int64                      `json:"base_updated_at,omitempty"`
}

type BankDeleteData struct {
	CourseKey string `json:"course_key"`
	DeletedAt int64  `json:"deleted_at"`
}

type SnapshotCustomBank struct {
	Meta     model.BankMeta              `json:"meta"`
	Chapters map[string][]model.Question `json:"chapters"`
}

type SyncSnapshotPayload struct {
	V                   int                                  `json:"v"`
	GeneratedAt         int64                                `json:"generated_at"`
	Stats               map[string]model.QuestionStat        `json:"stats"`
	AppliedStatOps      []string                             `json:"applied_stat_ops"`
	IncorrectBooks      map[string][]model.IncorrectQuestion `json:"incorrect_books"`
	IncorrectTimestamps map[string]int64                     `json:"incorrect_timestamps"`
	IncorrectTombstones map[string]int64                     `json:"incorrect_tombstones"`
	CustomBanks         map[string]SnapshotCustomBank        `json:"custom_banks"`
	BankTombstones      map[string]int64                     `json:"bank_tombstones"`
	Session             json.RawMessage                      `json:"session"`
	Sessions            map[string]json.RawMessage           `json:"sessions,omitempty"`
	Prefs               *struct {
		Value     json.RawMessage `json:"value"`
		UpdatedAt int64           `json:"updated_at"`
	} `json:"prefs"`
	Shortcuts *struct {
		Value     json.RawMessage `json:"value"`
		UpdatedAt int64           `json:"updated_at"`
	} `json:"shortcuts"`
}

type PairHostState struct {
	Status          string `json:"status"`
	Code            string `json:"code"`
	HostSecret      string `json:"hostSecret"`
	ExpiresAt       int64  `json:"expiresAt"`
	GuestDeviceID   string `json:"guestDeviceId,omitempty"`
	GuestDeviceName string `json:"guestDeviceName,omitempty"`
	GuestPlatform   string `json:"guestPlatform,omitempty"`
	GuestEphPub     string `json:"guestEphPub,omitempty"`
	SasCode         string `json:"sasCode,omitempty"`
}

type PairGuestState struct {
	Status         string `json:"status"`
	Code           string `json:"code"`
	GuestSecret    string `json:"guestSecret"`
	ExpiresAt      int64  `json:"expiresAt"`
	HostDeviceName string `json:"hostDeviceName,omitempty"`
	HostPlatform   string `json:"hostPlatform,omitempty"`
	HostEphPub     string `json:"hostEphPub,omitempty"`
	SasCode        string `json:"sasCode,omitempty"`
}

type ConnectionTestResult struct {
	OK        bool   `json:"ok"`
	LatencyMs int64  `json:"latencyMs,omitempty"`
	Error     string `json:"error,omitempty"`
}

type ShareBankCreated struct {
	OK            bool   `json:"ok"`
	Code          string `json:"code"`
	FormattedCode string `json:"formatted_code"`
	BankName      string `json:"bank_name"`
	QuestionCount int    `json:"question_count"`
	ChapterCount  int    `json:"chapter_count"`
	ExpiresAt     int64  `json:"expires_at"`
}

type ShareBankPreview struct {
	OK            bool `json:"ok"`
	Code          string `json:"code"`
	FormattedCode string `json:"formatted_code"`
	Meta          struct {
		CourseName    string            `json:"course_name"`
		ChapterCount  int               `json:"chapter_count"`
		QuestionCount int               `json:"question_count"`
		ChapterNames  map[string]string `json:"chapter_names"`
	} `json:"meta"`
	Chapters  map[string][]model.Question `json:"chapters"`
	ExpiresAt int64                       `json:"expires_at"`
	Downloads int                         `json:"downloads"`
}
