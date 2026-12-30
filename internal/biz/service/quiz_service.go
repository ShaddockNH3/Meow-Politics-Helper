package service

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/cloudwego/hertz/pkg/common/hlog"

	"quiz/internal/biz/model"
	"quiz/internal/biz/repo"
)

// QuizService 编排速刷、正式答题、错题回顾与服务端判分逻辑。
type QuizService struct {
	banks    *repo.BankRepo
	records  *repo.RecordRepo
	sessions *repo.SessionRepo
	syncer   SyncNotifier
}

// SetSyncNotifier 注入可选的同步旁路通知器。
func (s *QuizService) SetSyncNotifier(n SyncNotifier) {
	s.syncer = n
}

// NewQuizService 创建刷题业务服务。
func NewQuizService(banks *repo.BankRepo, records *repo.RecordRepo, sessions *repo.SessionRepo) *QuizService {
	return &QuizService{
		banks:    banks,
		records:  records,
		sessions: sessions,
	}
}

// StartReview 启动速刷模式（直接下发标准答案供快速浏览记忆）。
func (s *QuizService) StartReview(ctx context.Context, req *model.StartModeRequest) (*model.StartQuestionsResponse, error) {
	bank, ok := s.banks.GetForUser(req.UserID, req.Course)
	if !ok {
		return nil, model.BadRequestf("未知的题库: %s", req.Course)
	}
	selected := model.SelectQuestions(bank, req.ChapterChoice, req.OrderChoice)
	output := model.ToOutputQuestions(selected, bank, true)

	s.sessions.SaveMode(req.UserID, model.ModeReview, req.Course, output)
	hlog.CtxInfof(ctx, "用户 %s 开始速刷模式：题库=%s 章节=%v 顺序=%s 共 %d 题", req.UserID, req.Course, req.ChapterChoice, req.OrderChoice, len(output))

	return &model.StartQuestionsResponse{
		Message:        "速刷模式开始",
		TotalQuestions: len(output),
		Questions:      output,
	}, nil
}

// NextReviewQuestion 兼容逐步取下一题的速刷接口。
func (s *QuizService) NextReviewQuestion(_ context.Context, userID string) (*model.NextQuestionResponse, error) {
	q, completed, err := s.sessions.AdvanceReview(userID)
	if err != nil {
		return nil, err
	}
	if completed {
		return &model.NextQuestionResponse{
			Message:       "速刷完成！",
			QuizCompleted: true,
			Question:      nil,
		}, nil
	}
	return &model.NextQuestionResponse{
		QuizCompleted: false,
		Question:      q,
	}, nil
}

// StartQuiz 启动正式答题模式（初始响应隐藏标准答案，防网络抓包剧透，提交时由服务端判分并返回标准答案）。
func (s *QuizService) StartQuiz(ctx context.Context, req *model.StartModeRequest) (*model.StartQuestionsResponse, error) {
	bank, ok := s.banks.GetForUser(req.UserID, req.Course)
	if !ok {
		return nil, model.BadRequestf("未知的题库: %s", req.Course)
	}
	selected := model.SelectQuestions(bank, req.ChapterChoice, req.OrderChoice)
	output := model.ToOutputQuestions(selected, bank, false)

	s.sessions.SaveMode(req.UserID, model.ModeQuiz, req.Course, nil)
	hlog.CtxInfof(ctx, "用户 %s 开始答题模式：题库=%s 章节=%v 顺序=%s 共 %d 题", req.UserID, req.Course, req.ChapterChoice, req.OrderChoice, len(output))

	return &model.StartQuestionsResponse{
		Message:        "答题模式开始",
		TotalQuestions: len(output),
		Questions:      output,
	}, nil
}

// SubmitQuizAnswer 答题模式判分：定位原题、对比答案、持久化统计与错题本。
func (s *QuizService) SubmitQuizAnswer(ctx context.Context, req *model.SubmitAnswerRequest) (*model.SubmitAnswerResponse, error) {
	courseKey, chapterKey, index, err := model.ParseQuizQuestionID(req.QuizQuestionID)
	if err != nil {
		return nil, err
	}
	question, ok := s.banks.LookupQuestion(req.UserID, courseKey, chapterKey, index)
	if !ok {
		return nil, model.NotFound("找不到对应的原始题目（题库可能已被修改或删除）")
	}

	correct := model.IsCorrect(question, req.UserAnswer)
	normAns := model.NormalizeAnswer(req.UserAnswer)
	if err := s.records.RecordAnswer(req.UserID, courseKey, question, normAns, correct); err != nil {
		hlog.CtxErrorf(ctx, "用户 %s 记录答题结果失败: %v", req.UserID, err)
		return nil, model.InternalError("保存答题记录失败", err)
	}
	if s.syncer != nil {
		s.syncer.OnAnswerRecorded(req.UserID, courseKey, question, normAns, correct)
	}

	return &model.SubmitAnswerResponse{
		Message:       "答案已记录",
		Correct:       correct,
		CorrectAnswer: question.CorrectAnswer,
	}, nil
}

// StartIncorrectReview 启动错题回顾模式（随机打乱，初始响应隐藏标准答案，提交时服务端判分）。
func (s *QuizService) StartIncorrectReview(ctx context.Context, req *model.StartIncorrectReviewRequest) (*model.StartQuestionsResponse, error) {
	bank, ok := s.banks.GetForUser(req.UserID, req.Course)
	if !ok {
		return nil, model.BadRequestf("未知的题库: %s", req.Course)
	}
	book, err := s.records.ListIncorrect(req.UserID, req.Course)
	if err != nil {
		hlog.CtxErrorf(ctx, "用户 %s 加载 %s 错题本失败: %v", req.UserID, req.Course, err)
		return nil, model.InternalError("加载用户错题本失败", err)
	}
	if len(book) == 0 {
		return &model.StartQuestionsResponse{
			Message:        "错题簿是空的哦！太棒啦！",
			TotalQuestions: 0,
			Questions:      []model.OutputQuestion{},
		}, nil
	}

	model.Shuffle(book)
	output := model.IncorrectToOutputQuestions(book, bank, req.Course, false)
	s.sessions.SaveMode(req.UserID, model.ModeIncorrectReview, req.Course, output)

	hlog.CtxInfof(ctx, "用户 %s 开始错题回顾：题库=%s 共 %d 题", req.UserID, req.Course, len(output))
	return &model.StartQuestionsResponse{
		Message:        "错题回顾模式开始",
		TotalQuestions: len(output),
		Questions:      output,
	}, nil
}

// SubmitIncorrectAnswer 错题回顾提交判分；若答对且开启 AutoDelete 则原子移出错题本并归档。
func (s *QuizService) SubmitIncorrectAnswer(ctx context.Context, req *model.SubmitIncorrectAnswerRequest) (*model.SubmitAnswerResponse, error) {
	courseKey := strings.TrimSpace(req.Course)
	chapterKey := strings.TrimSpace(req.OriginalChapter)
	qNumber := strings.TrimSpace(req.OriginalQuestionNumber)

	// 兼容仅传 quiz_question_id ("incorrect_<course>_<chapter>_<qnum>_<idx>") 的旧调用格式
	if (courseKey == "" || chapterKey == "" || qNumber == "") && strings.HasPrefix(req.QuizQuestionID, "incorrect_") {
		raw := strings.TrimPrefix(req.QuizQuestionID, "incorrect_")
		parts := strings.Split(raw, "_")
		if len(parts) >= 4 {
			if courseKey == "" {
				courseKey = strings.Join(parts[:len(parts)-3], "_")
			}
			if chapterKey == "" {
				chapterKey = parts[len(parts)-3]
			}
			if qNumber == "" {
				qNumber = parts[len(parts)-2]
			}
		}
	}
	if courseKey == "" {
		courseKey = "maogai"
	}

	item, found, err := s.records.FindIncorrect(req.UserID, courseKey, chapterKey, qNumber)
	if err != nil {
		hlog.CtxErrorf(ctx, "用户 %s 查询错题失败: %v", req.UserID, err)
		return nil, model.InternalError("读取错题本失败", err)
	}

	var correctAnswer string
	if found {
		correctAnswer = item.CorrectAnswer
	} else if bank, ok := s.banks.GetForUser(req.UserID, courseKey); ok {
		// 若该题已被提前手动移出，尝试回退从原题库核对答案
		for _, q := range bank.Chapters[chapterKey] {
			if q.QuestionNumber == qNumber {
				correctAnswer = q.CorrectAnswer
				break
			}
		}
	}
	if correctAnswer == "" {
		return nil, model.NotFound("未找到该错题记录")
	}

	correct := model.IsCorrect(model.Question{CorrectAnswer: correctAnswer}, req.UserAnswer)
	autoDeleted := false
	if correct && req.AutoDelete && found {
		deleted, delErr := s.records.DeleteIncorrect(req.UserID, courseKey, chapterKey, qNumber)
		if delErr != nil {
			hlog.CtxWarnf(ctx, "用户 %s 自动移出错题失败: %v", req.UserID, delErr)
		} else {
			autoDeleted = deleted
			if deleted && s.syncer != nil {
				s.syncer.OnIncorrectDeleted(req.UserID, courseKey, chapterKey, qNumber)
			}
		}
	}

	return &model.SubmitAnswerResponse{
		Message:       "错题回顾判分完成",
		Correct:       correct,
		CorrectAnswer: correctAnswer,
		AutoDeleted:   autoDeleted,
	}, nil
}

// ListIncorrect 返回用户错题本列表（可选按课程筛选），按时间倒序稳定排列。
func (s *QuizService) ListIncorrect(ctx context.Context, req *model.ListIncorrectRequest) (*model.ListIncorrectResponse, error) {
	courseFilter := strings.TrimSpace(req.Course)
	var targetBanks []*model.Bank
	if courseFilter != "" {
		bank, ok := s.banks.GetForUser(req.UserID, courseFilter)
		if !ok {
			return nil, model.BadRequestf("未知的题库: %s", courseFilter)
		}
		targetBanks = []*model.Bank{bank}
	} else {
		banks, err := s.banks.ListForUser(req.UserID)
		if err != nil {
			hlog.CtxErrorf(ctx, "用户 %s 加载题库列表失败: %v", req.UserID, err)
			return nil, model.InternalError("加载题库列表失败", err)
		}
		targetBanks = banks
	}

	type stampedItem struct {
		ts   time.Time
		item model.IncorrectListItem
	}
	collected := make([]stampedItem, 0)
	for _, bank := range targetBanks {
		book, err := s.records.ListIncorrect(req.UserID, bank.Key)
		if err != nil {
			hlog.CtxErrorf(ctx, "用户 %s 加载 %s 错题本失败: %v", req.UserID, bank.Key, err)
			return nil, model.InternalError("加载用户错题本失败", err)
		}
		for _, rec := range book {
			courseKey := rec.Course
			if courseKey == "" {
				courseKey = bank.Key
			}
			ts := ""
			if !rec.Timestamp.IsZero() {
				ts = rec.Timestamp.Format(time.RFC3339)
			}
			collected = append(collected, stampedItem{
				ts: rec.Timestamp,
				item: model.IncorrectListItem{
					Course:          courseKey,
					CourseName:      bank.Name,
					OriginalChapter: rec.OriginalChapter,
					ChapterName:     model.ResolveChapterLabel(bank, rec.OriginalChapter),
					QuestionNumber:  rec.QuestionNumber,
					QuestionType:    rec.QuestionType,
					QuestionText:    rec.QuestionText,
					Options:         rec.Options,
					CorrectAnswer:   rec.CorrectAnswer,
					UserAnswer:      rec.UserAnswer,
					Timestamp:       ts,
				},
			})
		}
	}

	sort.SliceStable(collected, func(i, j int) bool {
		return collected[i].ts.After(collected[j].ts)
	})

	items := make([]model.IncorrectListItem, len(collected))
	for i := range collected {
		items[i] = collected[i].item
	}
	return &model.ListIncorrectResponse{
		Items: items,
		Total: len(items),
	}, nil
}

// DeleteIncorrectQuestion 从错题本手动移除指定题目。
func (s *QuizService) DeleteIncorrectQuestion(ctx context.Context, req *model.DeleteIncorrectQuestionRequest) (bool, error) {
	courseKey := strings.TrimSpace(req.Course)
	if courseKey == "" {
		courseKey = "maogai"
	}
	if _, ok := s.banks.GetForUser(req.UserID, courseKey); !ok {
		return false, model.BadRequestf("未知的题库: %s", courseKey)
	}
	deleted, err := s.records.DeleteIncorrect(req.UserID, courseKey, req.OriginalChapter, req.OriginalQuestionNumber)
	if err != nil {
		hlog.CtxErrorf(ctx, "用户 %s 删除错题失败: %v", req.UserID, err)
		return false, model.InternalError("删除错题失败", err)
	}
	if deleted && s.syncer != nil {
		s.syncer.OnIncorrectDeleted(req.UserID, courseKey, req.OriginalChapter, req.OriginalQuestionNumber)
	}
	return deleted, nil
}
