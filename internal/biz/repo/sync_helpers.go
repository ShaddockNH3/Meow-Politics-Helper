package repo

import (
	"fmt"
	"strings"
	"time"

	"quiz/internal/biz/model"
)

// LoadStatsSnapshot 读取用户完整答题统计字典（用于生成同步快照）。
func (r *RecordRepo) LoadStatsSnapshot(userID string) (map[string]model.QuestionStat, error) {
	stats := make(map[string]model.QuestionStat)
	err := r.store.LoadJSON(userID, "", statsFileName, &stats)
	return stats, err
}

// ListAllIncorrectBooks 返回用户所有课程的非空错题本映射（用于同步快照）。
func (r *RecordRepo) ListAllIncorrectBooks(userID string) (map[string][]model.IncorrectQuestion, error) {
	result := make(map[string][]model.IncorrectQuestion)
	err := r.store.WithUserRLock(userID, func() error {
		files, err := r.store.ListFilesUnchecked(userID, "")
		if err != nil {
			return err
		}
		for _, name := range files {
			if strings.HasSuffix(name, incorrectSuffix) && !strings.HasSuffix(name, deletedSuffix) {
				courseKey := strings.TrimSuffix(name, incorrectSuffix)
				book := []model.IncorrectQuestion{}
				if loadErr := r.store.LoadJSONUnchecked(userID, "", name, &book); loadErr != nil {
					return loadErr
				}
				if len(book) > 0 {
					result[courseKey] = book
				}
			}
		}
		return nil
	})
	return result, err
}

// ApplyStatDelta 增量累加单题统计（供远端同步 op 合并）。
func (r *RecordRepo) ApplyStatDelta(userID, courseKey, chapterKey, qNumber string, correctDelta, errorDelta int, lastAnswered string) error {
	return r.store.WithUserLock(userID, func() error {
		stats := make(map[string]model.QuestionStat)
		if err := r.store.LoadJSONUnchecked(userID, "", statsFileName, &stats); err != nil {
			return err
		}
		statKey := fmt.Sprintf("%s_%s_%s", courseKey, chapterKey, qNumber)
		cur := stats[statKey]
		cur.CourseKey = courseKey
		cur.OriginalChapterKey = chapterKey
		cur.OriginalQuestionNumber = qNumber
		cur.CorrectCount += correctDelta
		cur.ErrorCount += errorDelta
		if t, err := time.Parse(time.RFC3339, lastAnswered); err == nil && t.After(cur.LastAnswered) {
			cur.LastAnswered = t
		} else if t, err := time.Parse(time.RFC3339Nano, lastAnswered); err == nil && t.After(cur.LastAnswered) {
			cur.LastAnswered = t
		}
		stats[statKey] = cur
		return r.store.SaveJSONUnchecked(userID, "", statsFileName, stats)
	})
}

// MergeStatsFromSnapshot 按 max 合并快照中的答题统计。
func (r *RecordRepo) MergeStatsFromSnapshot(userID string, remote map[string]model.QuestionStat) error {
	return r.store.WithUserLock(userID, func() error {
		stats := make(map[string]model.QuestionStat)
		if err := r.store.LoadJSONUnchecked(userID, "", statsFileName, &stats); err != nil {
			return err
		}
		for k, rs := range remote {
			ls, ok := stats[k]
			if !ok {
				stats[k] = rs
				continue
			}
			if rs.CorrectCount > ls.CorrectCount {
				ls.CorrectCount = rs.CorrectCount
			}
			if rs.ErrorCount > ls.ErrorCount {
				ls.ErrorCount = rs.ErrorCount
			}
			if rs.LastAnswered.After(ls.LastAnswered) {
				ls.LastAnswered = rs.LastAnswered
			}
			stats[k] = ls
		}
		return r.store.SaveJSONUnchecked(userID, "", statsFileName, stats)
	})
}

// UpsertIncorrectFromSync 将远端错题去重合并到本地错题本。
func (r *RecordRepo) UpsertIncorrectFromSync(userID, courseKey string, rec model.IncorrectQuestion) (bool, error) {
	changed := false
	err := r.store.WithUserLock(userID, func() error {
		book := []model.IncorrectQuestion{}
		fileName := incorrectFileName(courseKey)
		if err := r.store.LoadJSONUnchecked(userID, "", fileName, &book); err != nil {
			return err
		}
		for _, item := range book {
			if item.OriginalChapter == rec.OriginalChapter &&
				(item.QuestionNumber == rec.QuestionNumber || item.QuestionText == rec.QuestionText) {
				return nil
			}
		}
		rec.Course = courseKey
		book = append(book, rec)
		changed = true
		return r.store.SaveJSONUnchecked(userID, "", fileName, book)
	})
	return changed, err
}

// DeleteIncorrectFromSync 同步删除本地错题本指定题目。
func (r *RecordRepo) DeleteIncorrectFromSync(userID, courseKey, chapterKey, qNumber string) (bool, error) {
	removed := false
	err := r.store.WithUserLock(userID, func() error {
		book := []model.IncorrectQuestion{}
		fileName := incorrectFileName(courseKey)
		if err := r.store.LoadJSONUnchecked(userID, "", fileName, &book); err != nil {
			return err
		}
		if len(book) == 0 {
			return nil
		}
		next := make([]model.IncorrectQuestion, 0, len(book))
		for _, item := range book {
			if !removed && item.OriginalChapter == chapterKey && item.QuestionNumber == qNumber {
				removed = true
				continue
			}
			next = append(next, item)
		}
		if !removed {
			return nil
		}
		return r.store.SaveJSONUnchecked(userID, "", fileName, next)
	})
	return removed, err
}

// ClearUserRecordsFromSync 清空远端广播要求清除的统计与错题（仍采用备份策略保安全）。
func (r *RecordRepo) ClearUserRecordsFromSync(userID string) error {
	return r.ClearUserRecords(userID)
}

// ListCustomPayloadsForSync 返回指定用户全部自定义题库的完整载荷（供同步快照使用）。
func (r *BankRepo) ListCustomPayloadsForSync(userID string) (map[string]*model.CustomBankPayload, error) {
	result := make(map[string]*model.CustomBankPayload)
	if err := r.ensureUserCustomLoaded(userID); err != nil {
		return nil, err
	}
	r.mu.RLock()
	keys := make([]string, 0, len(r.userBanks[userID]))
	for k := range r.userBanks[userID] {
		keys = append(keys, k)
	}
	r.mu.RUnlock()

	for _, k := range keys {
		p, err := r.LoadCustomPayload(userID, k)
		if err == nil && p != nil {
			result[k] = p
		}
	}
	return result, nil
}
