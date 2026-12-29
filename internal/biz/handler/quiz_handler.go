package handler

import (
	"context"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/protocol/consts"

	"quiz/internal/biz/model"
)

// StartReview POST /api/review/start
func (h *Handler) StartReview(ctx context.Context, c *app.RequestContext) {
	var req model.StartModeRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Quiz.StartReview(ctx, &req)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// NextReviewQuestion POST /api/review/next
func (h *Handler) NextReviewQuestion(ctx context.Context, c *app.RequestContext) {
	var req model.UserOnlyRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Quiz.NextReviewQuestion(ctx, req.UserID)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// StartQuiz POST /api/quiz/start
func (h *Handler) StartQuiz(ctx context.Context, c *app.RequestContext) {
	var req model.StartModeRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Quiz.StartQuiz(ctx, &req)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// SubmitQuizAnswer POST /api/quiz/submit (及兼容路由 /api/quiz/submit_answer)
func (h *Handler) SubmitQuizAnswer(ctx context.Context, c *app.RequestContext) {
	var req model.SubmitAnswerRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Quiz.SubmitQuizAnswer(ctx, &req)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// StartIncorrectReview POST /api/incorrect/start (及兼容路由 /api/incorrect_questions/review/start)
func (h *Handler) StartIncorrectReview(ctx context.Context, c *app.RequestContext) {
	var req model.StartIncorrectReviewRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Quiz.StartIncorrectReview(ctx, &req)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// SubmitIncorrectAnswer POST /api/incorrect/submit (及兼容路由 /api/incorrect_questions/review/submit_answer)
func (h *Handler) SubmitIncorrectAnswer(ctx context.Context, c *app.RequestContext) {
	var req model.SubmitIncorrectAnswerRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Quiz.SubmitIncorrectAnswer(ctx, &req)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// ListIncorrect GET /api/incorrect/list
func (h *Handler) ListIncorrect(ctx context.Context, c *app.RequestContext) {
	var req model.ListIncorrectRequest
	if !bindAndValidate(c, &req) {
		return
	}
	resp, err := h.Quiz.ListIncorrect(ctx, &req)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.JSON(consts.StatusOK, resp)
}

// DeleteIncorrectQuestion POST /api/incorrect/delete (及兼容路由 /api/incorrect_questions/delete)
func (h *Handler) DeleteIncorrectQuestion(ctx context.Context, c *app.RequestContext) {
	var req model.DeleteIncorrectQuestionRequest
	if !bindAndValidate(c, &req) {
		return
	}
	_, err := h.Quiz.DeleteIncorrectQuestion(ctx, &req)
	if err != nil {
		writeError(ctx, c, err)
		return
	}
	c.Status(consts.StatusNoContent)
}
