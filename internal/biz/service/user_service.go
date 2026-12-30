// Package service 是业务逻辑层，编排领域规则与各数据仓库，不直接接触 HTTP 协议或底层文件系统。
package service

import (
	"context"

	"github.com/cloudwego/hertz/pkg/common/hlog"

	"quiz/internal/biz/model"
	"quiz/internal/biz/repo"
)

// UserService 负责用户会话初始化与账户数据清理。
type UserService struct {
	store    *repo.FileStore
	records  *repo.RecordRepo
	sessions *repo.SessionRepo
	syncer   SyncNotifier
}

// SetSyncNotifier 注入可选的同步旁路通知器。
func (s *UserService) SetSyncNotifier(n SyncNotifier) {
	s.syncer = n
}

// NewUserService 创建用户服务。
func NewUserService(store *repo.FileStore, records *repo.RecordRepo, sessions *repo.SessionRepo) *UserService {
	return &UserService{
		store:    store,
		records:  records,
		sessions: sessions,
	}
}

// InitSession 校验用户身份、初始化数据目录并激活内存会话。
func (s *UserService) InitSession(ctx context.Context, userID string) (*model.InitSessionResponse, error) {
	if err := model.ValidateUserID(userID); err != nil {
		return nil, err
	}
	isNew, dir, err := s.store.EnsureUserDir(userID)
	if err != nil {
		hlog.CtxErrorf(ctx, "为用户 %s 初始化数据目录失败: %v", userID, err)
		return nil, model.InternalError("无法初始化用户数据存储区", err)
	}
	s.sessions.Touch(userID)

	msg := "用户会话已建立"
	if isNew {
		msg = "新用户会话已创建并初始化成功"
		hlog.CtxInfof(ctx, "新用户 %s 首次登录，已创建数据目录: %s", userID, dir)
	}
	return &model.InitSessionResponse{
		UserID:    userID,
		Message:   msg,
		IsNewUser: isNew,
	}, nil
}

// ClearUserData 备份清理用户的错题本与统计数据，并重置内存会话。
func (s *UserService) ClearUserData(ctx context.Context, userID string) (*model.MessageResponse, error) {
	if err := model.ValidateUserID(userID); err != nil {
		return nil, err
	}
	if err := s.records.ClearUserRecords(userID); err != nil {
		hlog.CtxErrorf(ctx, "清理用户 %s 数据失败: %v", userID, err)
		return nil, model.InternalError("清理用户数据时发生错误", err)
	}
	s.sessions.Clear(userID)
	if s.syncer != nil {
		s.syncer.OnUserDataCleared(userID)
	}
	hlog.CtxInfof(ctx, "用户 %s 的错题本与答题统计已完成备份清理", userID)
	return &model.MessageResponse{Message: "用户数据（错题本和统计）已成功备份并清理"}, nil
}
