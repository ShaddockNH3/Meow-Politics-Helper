package repo

import (
	"fmt"
	"strings"
	"time"

	"github.com/cloudwego/hertz/pkg/common/hlog"

	"quiz/internal/biz/model"
)

const (
	statsFileName   = "question_stats.json"
	incorrectSuffix = "_incorrect_questions.json"
	deletedSuffix   = "_deleted_incorrect_questions.json"
)

func incorrectFileName(courseKey string) string {
	return courseKey + incorrectSuffix
}

func deletedHistoryFileName(courseKey string) string {
	return courseKey + deletedSuffix
}

// RecordRepo 负责错题本与答题统计的持久化读写（全程受用户级读写锁保护）。
type RecordRepo struct {
	store *FileStore
}

// NewRecordRepo 创建答题记录仓库。
func NewRecordRepo(store *FileStore) *RecordRepo {
	return &RecordRepo{store: store}
}

// RecordAnswer 原子更新单题统计，并在答错时去重写入对应课程错题本。
func (r *RecordRepo) RecordAnswer(userID, courseKey string, q model.Question, userAnswer string, correct bool) error {
	return r.store.WithUserLock(userID, func() error {
		stats := make(map[string]model.QuestionStat)
		if err := r.store.LoadJSONUnchecked(userID, "", statsFileName, &stats); err != nil {
			return fmt.Errorf("加载用户统计失败: %w", err)
		}

		// 新版键带课程前缀，防止不同课程同章节题号互相覆盖；若存在旧版无前缀键则平滑迁移合并
		statKey := fmt.Sprintf("%s_%s_%s", courseKey, q.OriginalChapterKey, q.QuestionNumber)
		legacyKey := fmt.Sprintf("%s_%s", q.OriginalChapterKey, q.QuestionNumber)
		entry, exists := stats[statKey]
		if !exists {
			if legacy, ok := stats[legacyKey]; ok && legacy.CourseKey == "" {
				entry = legacy
				delete(stats, legacyKey)
			}
		}
		entry.CourseKey = courseKey
		entry.OriginalChapterKey = q.OriginalChapterKey
		entry.OriginalQuestionNumber = q.QuestionNumber
		if correct {
			entry.CorrectCount++
		} else {
			entry.ErrorCount++
		}
		entry.LastAnswered = time.Now()
		stats[statKey] = entry

		if err := r.store.SaveJSONUnchecked(userID, "", statsFileName, stats); err != nil {
			return fmt.Errorf("保存用户统计失败: %w", err)
		}

		if !correct {
			return r.addIncorrectUnchecked(userID, courseKey, q, userAnswer)
		}
		return nil
	})
}

func (r *RecordRepo) addIncorrectUnchecked(userID, courseKey string, q model.Question, userAnswer string) error {
	book := []model.IncorrectQuestion{}
	fileName := incorrectFileName(courseKey)
	if err := r.store.LoadJSONUnchecked(userID, "", fileName, &book); err != nil {
		return fmt.Errorf("加载用户错题本失败: %w", err)
	}
	for idx := range book {
		if book[idx].QuestionText == q.QuestionText && book[idx].OriginalChapter == q.OriginalChapterKey {
			return nil
		}
	}
	book = append(book, model.IncorrectQuestion{
		Course:          courseKey,
		QuestionNumber:  q.QuestionNumber,
		QuestionType:    q.QuestionType,
		QuestionText:    q.QuestionText,
		Options:         q.Options,
		CorrectAnswer:   q.CorrectAnswer,
		OriginalChapter: q.OriginalChapterKey,
		UserAnswer:      userAnswer,
		Timestamp:       time.Now(),
	})
	return r.store.SaveJSONUnchecked(userID, "", fileName, book)
}

// ListIncorrect 读取指定用户的课程错题本。
func (r *RecordRepo) ListIncorrect(userID, courseKey string) ([]model.IncorrectQuestion, error) {
	book := []model.IncorrectQuestion{}
	err := r.store.LoadJSON(userID, "", incorrectFileName(courseKey), &book)
	if err != nil {
		return nil, err
	}
	return book, nil
}

// CountIncorrect 返回指定用户某门课程当前的错题数量（出错或不存在时返回 0）。
func (r *RecordRepo) CountIncorrect(userID, courseKey string) int {
	if userID == "" {
		return 0
	}
	book, err := r.ListIncorrect(userID, courseKey)
	if err != nil {
		return 0
	}
	return len(book)
}

// FindIncorrect 在用户错题本中定位单题（用于错题回顾服务端判分）。
func (r *RecordRepo) FindIncorrect(userID, courseKey, chapterKey, questionNumber string) (model.IncorrectQuestion, bool, error) {
	book, err := r.ListIncorrect(userID, courseKey)
	if err != nil {
		return model.IncorrectQuestion{}, false, err
	}
	for _, item := range book {
		if item.OriginalChapter == chapterKey && item.QuestionNumber == questionNumber {
			return item, true, nil
		}
	}
	return model.IncorrectQuestion{}, false, nil
}

// DeleteIncorrect 从错题本移除指定题目并归档到已删历史。
func (r *RecordRepo) DeleteIncorrect(userID, courseKey, chapterKey, questionNumber string) (bool, error) {
	var removed bool
	err := r.store.WithUserLock(userID, func() error {
		book := []model.IncorrectQuestion{}
		fileName := incorrectFileName(courseKey)
		if err := r.store.LoadJSONUnchecked(userID, "", fileName, &book); err != nil {
			return err
		}
		if len(book) == 0 {
			return nil
		}

		updated := make([]model.IncorrectQuestion, 0, len(book))
		var deletedItem model.IncorrectQuestion
		for _, item := range book {
			if !removed && item.OriginalChapter == chapterKey && item.QuestionNumber == questionNumber {
				removed = true
				deletedItem = item
				deletedItem.DeletedAt = time.Now()
				continue
			}
			updated = append(updated, item)
		}
		if !removed {
			return nil
		}
		if err := r.store.SaveJSONUnchecked(userID, "", fileName, updated); err != nil {
			return err
		}

		history := []model.IncorrectQuestion{}
		histFile := deletedHistoryFileName(courseKey)
		if err := r.store.LoadJSONUnchecked(userID, "", histFile, &history); err != nil {
			hlog.Warnf("用户 %s 读取已删除错题历史失败: %v", userID, err)
		}
		history = append(history, deletedItem)
		if err := r.store.SaveJSONUnchecked(userID, "", histFile, history); err != nil {
			hlog.Warnf("用户 %s 保存已删除错题历史失败: %v", userID, err)
		}
		return nil
	})
	return removed, err
}

// PruneIncorrectForCourse 在自定义题库编辑保存后剔除已不存在的题目。
func (r *RecordRepo) PruneIncorrectForCourse(userID, courseKey string, chapters map[string][]model.Question) error {
	return r.store.WithUserLock(userID, func() error {
		book := []model.IncorrectQuestion{}
		fileName := incorrectFileName(courseKey)
		if err := r.store.LoadJSONUnchecked(userID, "", fileName, &book); err != nil || len(book) == 0 {
			return err
		}
		existing := make(map[string]bool)
		for chKey, questions := range chapters {
			for _, q := range questions {
				existing[chKey+"\x00"+q.QuestionNumber] = true
			}
		}
		filtered := make([]model.IncorrectQuestion, 0, len(book))
		for _, item := range book {
			if existing[item.OriginalChapter+"\x00"+item.QuestionNumber] {
				filtered = append(filtered, item)
			}
		}
		if len(filtered) == len(book) {
			return nil
		}
		return r.store.SaveJSONUnchecked(userID, "", fileName, filtered)
	})
}

// BackupCourseIncorrect 在删除自定义题库时将其错题记录备份清理。
func (r *RecordRepo) BackupCourseIncorrect(userID, courseKey string) error {
	stamp := time.Now().Format("2006_01_02_15_04_05")
	return r.store.WithUserLock(userID, func() error {
		return r.store.BackupRenameUnchecked(userID, "", incorrectFileName(courseKey), stamp)
	})
}

// ClearUserRecords 将用户的统计文件与所有课程错题本重命名备份（.bak）。
func (r *RecordRepo) ClearUserRecords(userID string) error {
	stamp := time.Now().Format("2006_01_02_15_04_05")
	return r.store.WithUserLock(userID, func() error {
		files, err := r.store.ListFilesUnchecked(userID, "")
		if err != nil {
			return err
		}
		for _, name := range files {
			if name == statsFileName || (strings.HasSuffix(name, incorrectSuffix) && !strings.HasSuffix(name, deletedSuffix)) {
				if err := r.store.BackupRenameUnchecked(userID, "", name, stamp); err != nil {
					hlog.Errorf("用户 %s 备份清理文件 %s 失败: %v", userID, name, err)
					return err
				}
			}
		}
		return nil
	})
}
