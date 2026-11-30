package repo

import (
	"sync"
	"time"

	"quiz/internal/biz/model"
)

// SessionRepo 线程安全地管理用户内存会话状态，不向业务层暴露底层锁。
type SessionRepo struct {
	mu       sync.RWMutex
	sessions map[string]*model.QuizSession
}

// NewSessionRepo 创建会话仓库。
func NewSessionRepo() *SessionRepo {
	return &SessionRepo{
		sessions: make(map[string]*model.QuizSession),
	}
}

// Touch 初始化或刷新用户内存会话。
func (r *SessionRepo) Touch(userID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.sessions[userID]
	if !ok {
		s = &model.QuizSession{UserID: userID}
		r.sessions[userID] = s
	}
	s.UpdatedAt = time.Now()
}

// SaveMode 记录用户当前所处模式与课程（速刷模式下同步保存题目队列以兼容逐步取题）。
func (r *SessionRepo) SaveMode(userID string, mode model.SessionMode, courseKey string, questions []model.OutputQuestion) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.sessions[userID] = &model.QuizSession{
		UserID:               userID,
		Mode:                 mode,
		Course:               courseKey,
		CurrentQuestions:     questions,
		CurrentQuestionIndex: 0,
		UpdatedAt:            time.Now(),
	}
}

// AdvanceReview 推进速刷进度并返回下一题。
func (r *SessionRepo) AdvanceReview(userID string) (*model.OutputQuestion, bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	s, ok := r.sessions[userID]
	if !ok || s.Mode != model.ModeReview {
		return nil, false, model.BadRequest("当前不处于速刷模式（或会话模式不匹配）")
	}
	s.UpdatedAt = time.Now()
	s.CurrentQuestionIndex++
	if s.CurrentQuestionIndex >= len(s.CurrentQuestions) {
		return nil, true, nil
	}
	q := s.CurrentQuestions[s.CurrentQuestionIndex]
	return &q, false, nil
}

// Clear 移除指定用户的内存会话。
func (r *SessionRepo) Clear(userID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.sessions, userID)
}
