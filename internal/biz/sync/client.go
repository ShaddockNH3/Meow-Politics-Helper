package sync

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type apiError struct {
	Status  int
	Message string
}

func (e *apiError) Error() string { return e.Message }

type httpClient struct {
	hc *http.Client
}

func newHTTPClient() *httpClient {
	return &httpClient{
		hc: &http.Client{Timeout: 15 * time.Second},
	}
}

func normalizeURL(raw string) string {
	return strings.TrimRight(strings.TrimSpace(raw), "/")
}

func (c *httpClient) doJSON(ctx context.Context, serverURL, method, path, token string, body any, out any) error {
	base := normalizeURL(serverURL)
	if base == "" {
		return errors.New("请先填写同步服务地址（例如 https://your-worker.workers.dev）")
	}
	var reqBody io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reqBody = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, base+path, reqBody)
	if err != nil {
		return err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := c.hc.Do(req)
	if err != nil {
		return fmt.Errorf("连接同步服务失败: %w", err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		var errResp struct {
			Error   string `json:"error"`
			Message string `json:"message"`
		}
		_ = json.Unmarshal(data, &errResp)
		msg := errResp.Error
		if msg == "" {
			msg = errResp.Message
		}
		if msg == "" {
			msg = fmt.Sprintf("请求失败（HTTP %d）", resp.StatusCode)
		}
		return &apiError{Status: resp.StatusCode, Message: msg}
	}
	if out != nil && len(bytes.TrimSpace(data)) > 0 {
		return json.Unmarshal(data, out)
	}
	return nil
}

func (c *httpClient) TestHealth(ctx context.Context, serverURL string) ConnectionTestResult {
	start := time.Now()
	var resp struct {
		OK bool `json:"ok"`
	}
	err := c.doJSON(ctx, serverURL, http.MethodGet, "/api/sync/health", "", nil, &resp)
	if err != nil {
		return ConnectionTestResult{OK: false, Error: err.Error()}
	}
	if !resp.OK {
		return ConnectionTestResult{OK: false, Error: "服务返回异常状态"}
	}
	ms := time.Since(start).Milliseconds()
	if ms < 1 {
		ms = 1
	}
	return ConnectionTestResult{OK: true, LatencyMs: ms}
}

type vaultAuthResp struct {
	OK          bool   `json:"ok"`
	VaultID     string `json:"vault_id"`
	DeviceID    string `json:"device_id"`
	DeviceToken string `json:"device_token"`
	LatestSeq   int64  `json:"latest_seq"`
}

func (c *httpClient) CreateVault(ctx context.Context, serverURL, vaultID, authProof, deviceID, deviceName string) (*vaultAuthResp, error) {
	var out vaultAuthResp
	err := c.doJSON(ctx, serverURL, http.MethodPost, "/api/sync/vault/create", "", map[string]string{
		"vault_id":    vaultID,
		"auth_proof":  authProof,
		"device_id":   deviceID,
		"device_name": deviceName,
		"platform":    "local",
	}, &out)
	return &out, err
}

func (c *httpClient) RecoverVault(ctx context.Context, serverURL, vaultID, authProof, deviceID, deviceName string) (*vaultAuthResp, error) {
	var out vaultAuthResp
	err := c.doJSON(ctx, serverURL, http.MethodPost, "/api/sync/vault/recover", "", map[string]string{
		"vault_id":    vaultID,
		"auth_proof":  authProof,
		"device_id":   deviceID,
		"device_name": deviceName,
		"platform":    "local",
	}, &out)
	return &out, err
}

type incomingOp struct {
	OpID       string `json:"op_id"`
	DeviceID   string `json:"device_id"`
	Ciphertext string `json:"ciphertext"`
}

type pushResp struct {
	OK         bool  `json:"ok"`
	LatestSeq  int64 `json:"latest_seq"`
	Accepted   int   `json:"accepted"`
	Duplicates int   `json:"duplicates"`
}

func (c *httpClient) PushOps(ctx context.Context, serverURL, token, vaultID string, ops []incomingOp) (*pushResp, error) {
	var out pushResp
	err := c.doJSON(ctx, serverURL, http.MethodPost, "/api/sync/push", token, map[string]any{
		"vault_id": vaultID,
		"ops":      ops,
	}, &out)
	return &out, err
}

type pullResp struct {
	OK        bool `json:"ok"`
	LatestSeq int64 `json:"latest_seq"`
	Snapshot  *struct {
		BaseSeq    int64  `json:"base_seq"`
		Ciphertext string `json:"ciphertext"`
		CreatedAt  int64  `json:"created_at"`
	} `json:"snapshot"`
	Ops []struct {
		Seq        int64  `json:"seq"`
		OpID       string `json:"op_id"`
		DeviceID   string `json:"device_id"`
		Ciphertext string `json:"ciphertext"`
		CreatedAt  int64  `json:"created_at"`
	} `json:"ops"`
	HasMore bool `json:"has_more"`
}

func (c *httpClient) PullOps(ctx context.Context, serverURL, token, vaultID string, since int64) (*pullResp, error) {
	var out pullResp
	path := fmt.Sprintf("/api/sync/pull?vault_id=%s&since=%d&limit=200", url.QueryEscape(vaultID), since)
	err := c.doJSON(ctx, serverURL, http.MethodGet, path, token, nil, &out)
	return &out, err
}

func (c *httpClient) SaveSnapshot(ctx context.Context, serverURL, token, vaultID string, baseSeq int64, ciphertext string) error {
	return c.doJSON(ctx, serverURL, http.MethodPost, "/api/sync/snapshot", token, map[string]any{
		"vault_id":   vaultID,
		"base_seq":   baseSeq,
		"ciphertext": ciphertext,
	}, nil)
}

func (c *httpClient) ListDevices(ctx context.Context, serverURL, token, vaultID string) ([]DeviceInfo, error) {
	var out struct {
		Devices []DeviceInfo `json:"devices"`
	}
	err := c.doJSON(ctx, serverURL, http.MethodGet, "/api/sync/devices?vault_id="+url.QueryEscape(vaultID), token, nil, &out)
	return out.Devices, err
}

func (c *httpClient) RenameDevice(ctx context.Context, serverURL, token, vaultID, targetID, name string) error {
	return c.doJSON(ctx, serverURL, http.MethodPost, "/api/sync/devices/rename", token, map[string]string{
		"vault_id":         vaultID,
		"target_device_id": targetID,
		"name":             name,
	}, nil)
}

func (c *httpClient) RevokeDevice(ctx context.Context, serverURL, token, vaultID, targetID string) error {
	return c.doJSON(ctx, serverURL, http.MethodPost, "/api/sync/devices/revoke", token, map[string]string{
		"vault_id":         vaultID,
		"target_device_id": targetID,
	}, nil)
}

func (c *httpClient) PairCreate(ctx context.Context, serverURL, token, vaultID, devID, devName, ephPubA string) (code, hostSecret string, expiresAt int64, err error) {
	var out struct {
		Code       string `json:"code"`
		HostSecret string `json:"host_secret"`
		ExpiresAt  int64  `json:"expires_at"`
	}
	err = c.doJSON(ctx, serverURL, http.MethodPost, "/api/sync/pair/create", token, map[string]string{
		"vault_id":         vaultID,
		"host_device_id":   devID,
		"host_device_name": devName,
		"host_platform":    "local",
		"eph_pub_a":        ephPubA,
	}, &out)
	return out.Code, out.HostSecret, out.ExpiresAt, err
}

type pairStatusResp struct {
	Status          string `json:"status"`
	ExpiresAt       int64  `json:"expires_at"`
	HostDeviceName  string `json:"host_device_name"`
	HostPlatform    string `json:"host_platform"`
	EphPubA         string `json:"eph_pub_a"`
	GuestDeviceID   string `json:"guest_device_id"`
	GuestDeviceName string `json:"guest_device_name"`
	GuestPlatform   string `json:"guest_platform"`
	EphPubB         string `json:"eph_pub_b"`
	VaultID         string `json:"vault_id"`
	SealedPayload   string `json:"sealed_payload"`
	GuestToken      string `json:"guest_token"`
}

func (c *httpClient) PairStatus(ctx context.Context, serverURL, code, role, secret string) (*pairStatusResp, error) {
	var out pairStatusResp
	path := fmt.Sprintf("/api/sync/pair/status?code=%s&role=%s&secret=%s",
		url.QueryEscape(code), url.QueryEscape(role), url.QueryEscape(secret))
	err := c.doJSON(ctx, serverURL, http.MethodGet, path, "", nil, &out)
	return &out, err
}

func (c *httpClient) PairClaim(ctx context.Context, serverURL, code, devID, devName, ephPubB string) (*pairStatusResp, string, error) {
	var out struct {
		OK             bool   `json:"ok"`
		EphPubA        string `json:"eph_pub_a"`
		HostDeviceName string `json:"host_device_name"`
		HostPlatform   string `json:"host_platform"`
		GuestSecret    string `json:"guest_secret"`
		ExpiresAt      int64  `json:"expires_at"`
	}
	err := c.doJSON(ctx, serverURL, http.MethodPost, "/api/sync/pair/claim", "", map[string]string{
		"code":              code,
		"guest_device_id":   devID,
		"guest_device_name": devName,
		"guest_platform":    "local",
		"eph_pub_b":         ephPubB,
	}, &out)
	if err != nil {
		return nil, "", err
	}
	return &pairStatusResp{
		Status:         "waiting",
		ExpiresAt:      out.ExpiresAt,
		HostDeviceName: out.HostDeviceName,
		HostPlatform:   out.HostPlatform,
		EphPubA:        out.EphPubA,
	}, out.GuestSecret, nil
}

func (c *httpClient) PairApprove(ctx context.Context, serverURL, token, code, hostSecret, sealedPayload string) error {
	return c.doJSON(ctx, serverURL, http.MethodPost, "/api/sync/pair/approve", token, map[string]string{
		"code":           code,
		"host_secret":    hostSecret,
		"sealed_payload": sealedPayload,
	}, nil)
}

func (c *httpClient) PairReject(ctx context.Context, serverURL, code, hostSecret string) error {
	return c.doJSON(ctx, serverURL, http.MethodPost, "/api/sync/pair/reject", "", map[string]string{
		"code":        code,
		"host_secret": hostSecret,
	}, nil)
}

func (c *httpClient) CreateShare(ctx context.Context, serverURL string, body any) (*ShareBankCreated, error) {
	var out ShareBankCreated
	err := c.doJSON(ctx, serverURL, http.MethodPost, "/api/share/create", "", body, &out)
	return &out, err
}

func (c *httpClient) GetShare(ctx context.Context, serverURL, code string) (*ShareBankPreview, error) {
	var out ShareBankPreview
	err := c.doJSON(ctx, serverURL, http.MethodGet, "/api/share/"+url.PathEscape(code), "", nil, &out)
	return &out, err
}
