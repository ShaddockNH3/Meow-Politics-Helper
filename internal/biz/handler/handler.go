// Package handler 是表现层（HTTP Transport），只负责参数绑定校验、调用 Service 与映射 HTTP 响应。
package handler

import (
	"context"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/common/hlog"
	"github.com/cloudwego/hertz/pkg/protocol/consts"

	"quiz/internal/biz/model"
	"quiz/internal/biz/service"
	"quiz/internal/biz/sync"
)

// Handler 聚合表现层所需的业务服务（严禁持有 Repo 或底层文件系统句柄）。
type Handler struct {
	User   *service.UserService
	Bank   *service.BankService
	Quiz   *service.QuizService
	System *service.SystemService
	Sync   *sync.SyncManager
}

// SetSyncManager 注入可选的本地同步管理器。
func (h *Handler) SetSyncManager(m *sync.SyncManager) {
	h.Sync = m
}

// New 创建表现层处理器集合。
func New(
	userSvc *service.UserService,
	bankSvc *service.BankService,
	quizSvc *service.QuizService,
	systemSvc *service.SystemService,
) *Handler {
	return &Handler{
		User:   userSvc,
		Bank:   bankSvc,
		Quiz:   quizSvc,
		System: systemSvc,
	}
}

func bindAndValidate(c *app.RequestContext, req any) bool {
	if err := c.BindAndValidate(req); err != nil {
		if appErr, ok := model.AsAppError(err); ok {
			c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: appErr.Message})
			return false
		}
		c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: "无效的请求参数: " + err.Error()})
		return false
	}
	return true
}

func writeError(ctx context.Context, c *app.RequestContext, err error) {
	if appErr, ok := model.AsAppError(err); ok {
		switch appErr.Kind {
		case model.ErrKindBadRequest:
			c.JSON(consts.StatusBadRequest, model.ErrorResponse{Error: appErr.Message})
		case model.ErrKindNotFound:
			c.JSON(consts.StatusNotFound, model.ErrorResponse{Error: appErr.Message})
		case model.ErrKindConflict:
			c.JSON(consts.StatusConflict, model.ErrorResponse{Error: appErr.Message})
		default:
			if appErr.Cause != nil {
				hlog.CtxErrorf(ctx, "内部服务异常: %s (%v)", appErr.Message, appErr.Cause)
			}
			c.JSON(consts.StatusInternalServerError, model.ErrorResponse{Error: appErr.Message})
		}
		return
	}
	hlog.CtxErrorf(ctx, "未分类服务异常: %v", err)
	c.JSON(consts.StatusInternalServerError, model.ErrorResponse{Error: "服务器内部错误"})
}
