package service

import "quiz/internal/biz/model"

// SyncNotifier 定义业务层向同步引擎发出的轻量旁路通知接口（可选注入）。
type SyncNotifier interface {
	OnAnswerRecorded(userID, courseKey string, q model.Question, userAnswer string, correct bool)
	OnIncorrectDeleted(userID, courseKey, chapterKey, qNumber string)
	OnUserDataCleared(userID string)
	OnCustomBankSaved(userID, courseKey string, meta model.BankMeta, chapters map[string][]model.Question, baseUpdatedAt int64)
	OnCustomBankDeleted(userID, courseKey string)
}
