package handler

import (
	"context"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"

	"quiz/internal/biz/model"
)

// ListCourses GET /api/courses
func (h *Handler) ListCourses(ctx context.Context, c *app.RequestContext) {
	var req model.ListCoursesRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Bank.ListCourses(ctx, req.UserID)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// CustomCourseDetail GET /api/courses/custom/detail
func (h *Handler) CustomCourseDetail(ctx context.Context, c *app.RequestContext) {
	var req model.CustomCourseDetailRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Bank.GetCustomDetail(ctx, &req)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// ImportJSON POST /api/courses/import-json
func (h *Handler) ImportJSON(ctx context.Context, c *app.RequestContext) {
	var req model.ImportJSONRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Bank.ImportJSON(ctx, &req)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// SaveCustomCourse POST /api/courses/custom/save
func (h *Handler) SaveCustomCourse(ctx context.Context, c *app.RequestContext) {
	var req model.SaveCustomCourseRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Bank.SaveCustomBank(ctx, &req)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// DeleteCustomCourse POST /api/courses/custom/delete (及兼容路由 /api/courses/delete)
func (h *Handler) DeleteCustomCourse(ctx context.Context, c *app.RequestContext) {
	var req model.DeleteCustomCourseRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Bank.DeleteCustomBank(ctx, &req)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}
