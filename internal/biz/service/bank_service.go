package service

import (
	"context"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/cloudwego/hertz/pkg/common/hlog"

	"quiz/internal/biz/model"
	"quiz/internal/biz/repo"
)

// BankService 负责题库查询、JSON 导入、可视化编辑保存与删除编排。
type BankService struct {
	banks   *repo.BankRepo
	records *repo.RecordRepo
	syncer  SyncNotifier
}

// SetSyncNotifier 注入可选的同步旁路通知器。
func (s *BankService) SetSyncNotifier(n SyncNotifier) {
	s.syncer = n
}

// NewBankService 创建题库业务服务。
func NewBankService(banks *repo.BankRepo, records *repo.RecordRepo) *BankService {
	return &BankService{
		banks:   banks,
		records: records,
	}
}

// ListCourses 返回内置题库与当前用户的专属自定义题库摘要（含当前课程错题数）。
func (s *BankService) ListCourses(ctx context.Context, userID string) (*model.ListCoursesResponse, error) {
	if userID != "" {
		if err := model.ValidateUserID(userID); err != nil {
			return nil, err
		}
	}
	banks, err := s.banks.ListForUser(userID)
	if err != nil {
		hlog.CtxErrorf(ctx, "读取用户 %s 题库列表失败: %v", userID, err)
		return nil, model.InternalError("加载题库列表失败", err)
	}

	infos := make([]model.BankInfo, 0, len(banks))
	for _, b := range banks {
		infos = append(infos, model.BankInfo{
			Key:            b.Key,
			Name:           b.Name,
			Category:       b.ResolveCategory(),
			MaxChapter:     b.MaxChapter,
			ChapterNames:   b.ChapterNamesList(),
			Custom:         b.Custom,
			QuestionCount:  b.QuestionCount(),
			IncorrectCount: s.records.CountIncorrect(userID, b.Key),
		})
	}
	return &model.ListCoursesResponse{Courses: infos}, nil
}

// GetCustomDetail 返回指定自定义题库的元信息与全部章节数据供编辑器使用。
func (s *BankService) GetCustomDetail(_ context.Context, req *model.CustomCourseDetailRequest) (*model.CustomCourseDetailResponse, error) {
	payload, err := s.banks.LoadCustomPayload(req.UserID, req.Course)
	if err != nil {
		return nil, err
	}
	return &model.CustomCourseDetailResponse{
		Meta:     &payload.Meta,
		Chapters: payload.Chapters,
	}, nil
}

// ImportJSON 解析用户粘贴的 JSON 文本，创建新自定义题库或追加到已有题库的新章节。
func (s *BankService) ImportJSON(ctx context.Context, req *model.ImportJSONRequest) (*model.ImportJSONResponse, error) {
	questions, err := model.ParseQuestionsJSON(req.JSONText)
	if err != nil {
		return nil, err
	}

	now := time.Now().UTC().Format(time.RFC3339)
	var meta model.BankMeta
	chapters := make(map[string][]model.Question)
	var courseKey, chapterKey string

	if req.TargetMode == "existing" {
		courseKey = strings.TrimSpace(req.TargetCourse)
		existing, loadErr := s.banks.LoadCustomPayload(req.UserID, courseKey)
		if loadErr != nil {
			return nil, loadErr
		}
		meta = existing.Meta
		if meta.ChapterNames == nil {
			meta.ChapterNames = make(map[string]string)
		}
		for k, v := range existing.Chapters {
			chapters[k] = v
		}
		chapterKey = normalizeChapterKey(req.ChapterKey, chapters)
		if _, exists := chapters[chapterKey]; exists {
			return nil, model.Conflict(fmt.Sprintf("章节 %s 已存在，请换一个章节号或留空自动分配新章节", chapterKey))
		}
	} else {
		courseName := strings.TrimSpace(req.CourseName)
		if courseName == "" {
			courseName = "自定义题库"
		}
		if strings.TrimSpace(req.CourseKey) != "" {
			courseKey = model.SanitizeCustomKey(req.CourseKey)
		} else {
			courseKey = model.SanitizeCustomKey(courseName)
		}
		meta = model.BankMeta{
			CourseKey:    courseKey,
			CourseName:   courseName,
			CreatedAt:    now,
			ChapterNames: make(map[string]string),
		}
		// 若该用户下同名 key 已存在且当前选的是新建模式，自动追加序号避免无意覆盖旧题库
		if _, exists := s.banks.GetForUser(req.UserID, courseKey); exists && strings.TrimSpace(req.CourseKey) == "" {
			courseKey = fmt.Sprintf("%s_%d", courseKey, time.Now().Unix()%10000)
			meta.CourseKey = courseKey
		}
		chapterKey = normalizeChapterKey(req.ChapterKey, chapters)
	}

	chapterName := strings.TrimSpace(req.ChapterName)
	if chapterName == "" {
		chapterName = fmt.Sprintf("第 %d 章", model.ParseIndex(chapterKey)+1)
	}
	chapters[chapterKey] = questions
	meta.ChapterNames[chapterKey] = chapterName
	meta.ChapterCount = len(chapters)
	meta.QuestionCount = countChapterQuestions(chapters)
	meta.UpdatedAt = now
	if meta.CreatedAt == "" {
		meta.CreatedAt = now
	}

	payload := &model.CustomBankPayload{
		Meta:     meta,
		Chapters: chapters,
	}
	if _, err := s.banks.SaveCustomPayload(req.UserID, courseKey, payload); err != nil {
		return nil, err
	}
	if s.syncer != nil {
		s.syncer.OnCustomBankSaved(req.UserID, courseKey, meta, chapters, 0)
	}

	hlog.CtxInfof(ctx, "用户 %s 导入 JSON 题库 %s (章节 %s, %d 题)", req.UserID, courseKey, chapterKey, len(questions))
	return &model.ImportJSONResponse{
		Message:    "JSON 题库已导入",
		Course:     &meta,
		ChapterKey: chapterKey,
		Questions:  len(questions),
	}, nil
}

// SaveCustomBank 保存编辑器提交的题库全量数据，并自动同步清理错题本中已被删除的题目。
func (s *BankService) SaveCustomBank(ctx context.Context, req *model.SaveCustomCourseRequest) (*model.SaveCustomCourseResponse, error) {
	rawChapters := req.Chapters
	if len(rawChapters) == 0 && len(req.Questions) > 0 {
		rawChapters = map[string][]model.Question{"0": req.Questions}
	}

	cleanedChapters := make(map[string][]model.Question, len(rawChapters))
	for key, list := range rawChapters {
		cleaned, err := model.NormalizeQuestionList(list)
		if err != nil {
			return nil, model.BadRequestf("章节 %d 校验未通过：%v", model.ParseIndex(key)+1, err)
		}
		cleanedChapters[strconv.Itoa(model.ParseIndex(key))] = cleaned
	}

	chapterNames := req.ChapterNames
	if chapterNames == nil {
		chapterNames = make(map[string]string)
	}
	compactedChapters, compactedNames := compactChapters(cleanedChapters, chapterNames)
	for key := range compactedChapters {
		if strings.TrimSpace(compactedNames[key]) == "" {
			compactedNames[key] = fmt.Sprintf("第 %d 章", model.ParseIndex(key)+1)
		}
	}

	now := time.Now().UTC().Format(time.RFC3339)
	createdAt := now
	var prevUpdatedAt int64
	if old, err := s.banks.LoadCustomPayload(req.UserID, req.Course); err == nil {
		if old.Meta.CreatedAt != "" {
			createdAt = old.Meta.CreatedAt
		}
		if t, parseErr := time.Parse(time.RFC3339, old.Meta.UpdatedAt); parseErr == nil {
			prevUpdatedAt = t.UnixMilli()
		}
	}

	meta := model.BankMeta{
		CourseKey:     req.Course,
		CourseName:    strings.TrimSpace(req.CourseName),
		ChapterNames:  compactedNames,
		ChapterCount:  len(compactedChapters),
		QuestionCount: countChapterQuestions(compactedChapters),
		CreatedAt:     createdAt,
		UpdatedAt:     now,
	}

	bank, err := s.banks.SaveCustomPayload(req.UserID, req.Course, &model.CustomBankPayload{
		Meta:     meta,
		Chapters: compactedChapters,
	})
	if err != nil {
		return nil, err
	}

	if pruneErr := s.records.PruneIncorrectForCourse(req.UserID, req.Course, bank.Chapters); pruneErr != nil {
		hlog.CtxWarnf(ctx, "保存自定义题库后裁剪错题本失败 (user=%s, course=%s): %v", req.UserID, req.Course, pruneErr)
	}
	if s.syncer != nil {
		s.syncer.OnCustomBankSaved(req.UserID, req.Course, meta, compactedChapters, prevUpdatedAt)
	}

	return &model.SaveCustomCourseResponse{
		Message:   "题库已保存",
		Course:    &meta,
		Questions: meta.QuestionCount,
	}, nil
}

// DeleteCustomBank 删除用户的自定义题库，并同步备份清理该题库关联的错题本。
func (s *BankService) DeleteCustomBank(ctx context.Context, req *model.DeleteCustomCourseRequest) (*model.MessageResponse, error) {
	if err := s.banks.DeleteCustomBank(req.UserID, req.Course); err != nil {
		return nil, err
	}
	if err := s.records.BackupCourseIncorrect(req.UserID, req.Course); err != nil {
		hlog.CtxWarnf(ctx, "删除自定义题库 %s 后备份清理错题文件失败: %v", req.Course, err)
	}
	if s.syncer != nil {
		s.syncer.OnCustomBankDeleted(req.UserID, req.Course)
	}
	hlog.CtxInfof(ctx, "用户 %s 已删除自定义题库 %s", req.UserID, req.Course)
	return &model.MessageResponse{Message: "自定义题库及关联错题记录已清理"}, nil
}

func normalizeChapterKey(value string, chapters map[string][]model.Question) string {
	value = strings.TrimSpace(value)
	if value == "" || strings.EqualFold(value, "auto") {
		return model.NextChapterKey(chapters)
	}
	return strconv.Itoa(model.ParseIndex(value))
}

func countChapterQuestions(chapters map[string][]model.Question) int {
	total := 0
	for _, list := range chapters {
		total += len(list)
	}
	return total
}

func compactChapters(chapters map[string][]model.Question, names map[string]string) (map[string][]model.Question, map[string]string) {
	keys := make([]string, 0, len(chapters))
	for k := range chapters {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		return model.ParseIndex(keys[i]) < model.ParseIndex(keys[j])
	})
	compacted := make(map[string][]model.Question, len(chapters))
	compactedNames := make(map[string]string, len(chapters))
	for idx, oldKey := range keys {
		newKey := strconv.Itoa(idx)
		compacted[newKey] = chapters[oldKey]
		if name := strings.TrimSpace(names[oldKey]); name != "" {
			compactedNames[newKey] = name
		}
	}
	return compacted, compactedNames
}
