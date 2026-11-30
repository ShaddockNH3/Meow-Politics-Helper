package handler

import (
	"context"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"

	"quiz/internal/biz/model"
)

// InitSession POST /api/session/init
func (h *Handler) InitSession(ctx context.Context, c *app.RequestContext) {
	var req model.InitSessionRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.User.InitSession(ctx, req.UserID)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// ClearUserData POST /api/user/data/clear
func (h *Handler) ClearUserData(ctx context.Context, c *app.RequestContext) {
	var req model.UserOnlyRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.User.ClearUserData(ctx, req.UserID)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// SystemInfo GET /api/system/info (及兼容路由 /api/network/info)
func (h *Handler) SystemInfo(ctx context.Context, c *app.RequestContext) {
	c.JSON(consts.StatusOK, h.System.GetSystemInfo(ctx))
}
