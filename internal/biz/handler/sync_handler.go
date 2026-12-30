package handler

import (
	"context"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"

	"quiz/internal/biz/model"
	"quiz/internal/biz/sync"
)

func (h *Handler) requireSync(c *app.RequestContext) bool {
	if h.Sync == nil {
		c.JSON(consts.StatusServiceUnavailable, model.ErrorResponse{Error: "同步模块未启用"})
		return false
	}
	return true
}

func (h *Handler) SyncStatus(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	userID := c.Query("user_id")
	if err := model.ValidateUserID(userID); err != nil {
		writeError(ctx, c, err)
		return
	}
	st, err := h.Sync.GetStatus(ctx, userID)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, st)
}

func (h *Handler) SyncTest(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		ServerURL string `json:"server_url"`
	}
	_ = c.Bind(&req)
	res := h.Sync.TestConnection(ctx, req.ServerURL)
	c.JSON(consts.StatusOK, res)
}

func (h *Handler) SyncCreateVault(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID     string `json:"user_id"`
		ServerURL  string `json:"server_url"`
		DeviceName string `json:"device_name"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	st, err := h.Sync.CreateVault(ctx, req.UserID, req.ServerURL, req.DeviceName)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, st)
}

func (h *Handler) SyncRecoverVault(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID       string `json:"user_id"`
		RecoveryCode string `json:"recovery_code"`
		ServerURL    string `json:"server_url"`
		DeviceName   string `json:"device_name"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	st, err := h.Sync.RecoverWithCode(ctx, req.UserID, req.RecoveryCode, req.ServerURL, req.DeviceName)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, st)
}

func (h *Handler) SyncNow(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID string `json:"user_id"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	st, err := h.Sync.SyncNow(ctx, req.UserID)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, st)
}

func (h *Handler) SyncUpdateConfig(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID    string               `json:"user_id"`
		ServerURL string               `json:"server_url"`
		Scopes    *sync.SyncScopePrefs `json:"scopes"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	st, err := h.Sync.UpdateConfig(ctx, req.UserID, req.ServerURL, req.Scopes)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, st)
}

func (h *Handler) SyncDisable(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID string `json:"user_id"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	st, err := h.Sync.Disable(req.UserID)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, st)
}

func (h *Handler) SyncRecoveryCode(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	userID := c.Query("user_id")
	if err := model.ValidateUserID(userID); err != nil {
		writeError(ctx, c, err)
		return
	}
	code, err := h.Sync.GetRecoveryCode(userID)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]string{"recovery_code": code})
}

func (h *Handler) SyncListDevices(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	userID := c.Query("user_id")
	if err := model.ValidateUserID(userID); err != nil {
		writeError(ctx, c, err)
		return
	}
	list, err := h.Sync.ListDevices(ctx, userID)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]any{"devices": list})
}

func (h *Handler) SyncRenameDevice(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID         string `json:"user_id"`
		TargetDeviceID string `json:"target_device_id"`
		Name           string `json:"name"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	if err := h.Sync.RenameDevice(ctx, req.UserID, req.TargetDeviceID, req.Name); err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) SyncRevokeDevice(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID         string `json:"user_id"`
		TargetDeviceID string `json:"target_device_id"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	if err := h.Sync.RevokeDevice(ctx, req.UserID, req.TargetDeviceID); err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) SyncPairCreate(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID string `json:"user_id"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	res, err := h.Sync.PairCreate(ctx, req.UserID)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, res)
}

func (h *Handler) SyncPairClaim(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID     string `json:"user_id"`
		Code       string `json:"code"`
		ServerURL  string `json:"server_url"`
		DeviceName string `json:"device_name"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	res, err := h.Sync.PairClaim(ctx, req.UserID, req.Code, req.ServerURL, req.DeviceName)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, res)
}

func (h *Handler) SyncPairStatus(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	userID := c.Query("user_id")
	if err := model.ValidateUserID(userID); err != nil {
		writeError(ctx, c, err)
		return
	}
	res, err := h.Sync.PairStatus(ctx, userID, c.Query("role"), c.Query("code"), c.Query("secret"))
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, res)
}

func (h *Handler) SyncPairApprove(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID     string `json:"user_id"`
		Code       string `json:"code"`
		HostSecret string `json:"host_secret"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	if err := h.Sync.PairApprove(ctx, req.UserID, req.Code, req.HostSecret); err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) SyncPairReject(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID     string `json:"user_id"`
		Code       string `json:"code"`
		HostSecret string `json:"host_secret"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	if err := h.Sync.PairReject(ctx, req.UserID, req.Code, req.HostSecret); err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) ShareCreate(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID    string `json:"user_id"`
		Course    string `json:"course"`
		TTLHours  int    `json:"ttl_hours"`
		ServerURL string `json:"server_url"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	res, err := h.Sync.CreateBankShare(ctx, req.UserID, req.Course, req.ServerURL, req.TTLHours)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, res)
}

func (h *Handler) SharePreview(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	userID := c.Query("user_id")
	if userID == "" {
		userID = "local"
	}
	res, err := h.Sync.PreviewBankShare(ctx, userID, c.Param("code"), c.Query("server_url"))
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, res)
}

func (h *Handler) ShareImport(ctx context.Context, c *app.RequestContext) {
	if !h.requireSync(c) {
		return
	}
	var req struct {
		UserID    string `json:"user_id"`
		Code      string `json:"code"`
		ServerURL string `json:"server_url"`
	}
	if err := c.Bind(&req); err != nil {
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: err.Error()})
		return
	}
	if err := model.ValidateUserID(req.UserID); err != nil {
		writeError(ctx, c, err)
		return
	}
	name, total, err := h.Sync.ImportBankShare(ctx, req.UserID, req.Code, req.ServerURL)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, map[string]any{
		"course_name": name,
		"questions":   total,
	})
}
