package repo

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/cloudwego/hertz/pkg/common/hlog"

	"quiz/internal/biz/model"
)

// CustomBankSubDir 保持与旧版一致的子目录名，确保老用户自定义题库无缝兼容。
const CustomBankSubDir = "ai_question_banks"

// BankRepo 管理只读内置题库与按用户严格隔离的自定义题库缓存及持久化。
type BankRepo struct {
	store *FileStore

	mu          sync.RWMutex
	builtin     map[string]*model.Bank
	builtinKeys []string
	userBanks   map[string]map[string]*model.Bank
	userLoaded  map[string]bool
}

// NewBankRepo 创建题库仓库。
func NewBankRepo(store *FileStore) *BankRepo {
	return &BankRepo{
		store:      store,
		builtin:    make(map[string]*model.Bank),
		userBanks:  make(map[string]map[string]*model.Bank),
		userLoaded: make(map[string]bool),
	}
}

// LoadBuiltinFromFS 扫描嵌入文件系统 root 目录下的所有内置题库。
func (r *BankRepo) LoadBuiltinFromFS(fsys fs.FS, root string) error {
	entries, err := fs.ReadDir(fsys, root)
	if err != nil {
		return fmt.Errorf("无法读取内置题库目录 %s: %w", root, err)
	}

	r.mu.Lock()
	defer r.mu.Unlock()

	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		dirPath := root + "/" + entry.Name()
		bank, loadErr := loadBuiltinDir(fsys, dirPath)
		if loadErr != nil {
			hlog.Warnf("跳过内置题库目录 %s: %v", dirPath, loadErr)
			continue
		}
		bank.PopulateIndices()
		r.builtin[bank.Key] = bank
		r.builtinKeys = append(r.builtinKeys, bank.Key)
		hlog.Infof("内置题库「%s」(%s) 加载完成：%d 章，共 %d 题", bank.Name, bank.Key, len(bank.Chapters), bank.QuestionCount())
	}
	sort.Slice(r.builtinKeys, func(i, j int) bool {
		// 保持毛概在前，其余按名称稳定排序
		bi, bj := r.builtin[r.builtinKeys[i]], r.builtin[r.builtinKeys[j]]
		if (bi.Key == "maogai") != (bj.Key == "maogai") {
			return bi.Key == "maogai"
		}
		return bi.Name < bj.Name
	})
	return nil
}

func loadBuiltinDir(fsys fs.FS, dirPath string) (*model.Bank, error) {
	metaData, err := fs.ReadFile(fsys, dirPath+"/meta.json")
	if err != nil {
		return nil, fmt.Errorf("缺少 meta.json: %w", err)
	}
	var meta model.BankMetaFile
	if err := json.Unmarshal(metaData, &meta); err != nil {
		return nil, fmt.Errorf("解析 meta.json 失败: %w", err)
	}
	meta.Key = strings.TrimSpace(meta.Key)
	if !model.IsValidBankKey(meta.Key) {
		return nil, fmt.Errorf("meta.json 的 key %q 不合法", meta.Key)
	}
	if strings.TrimSpace(meta.Name) == "" {
		return nil, fmt.Errorf("meta.json 缺少 name")
	}

	maxChapter := -1
	if meta.MaxChapter != nil {
		maxChapter = *meta.MaxChapter
		if maxChapter < 0 {
			return nil, fmt.Errorf("max_chapter 不能为负数")
		}
	} else {
		maxChapter = detectMaxChapter(fsys, dirPath)
		if maxChapter < 0 {
			return nil, fmt.Errorf("目录中没有找到任何章节文件（0.json、1.json…）")
		}
	}

	chapters := make(map[string][]model.Question, maxChapter+1)
	for i := 0; i <= maxChapter; i++ {
		chapterKey := strconv.Itoa(i)
		questions, chErr := loadChapterFile(fsys, dirPath+"/"+chapterKey+".json")
		if chErr != nil {
			hlog.Warnf("内置题库 %s 章节 %s 文件不可用，已初始化为空章节: %v", meta.Key, chapterKey, chErr)
		}
		chapters[chapterKey] = questions
	}

	return &model.Bank{
		Key:          meta.Key,
		Name:         meta.Name,
		Category:     meta.Category,
		Custom:       false,
		MaxChapter:   maxChapter,
		ChapterNames: meta.ChapterNames,
		Chapters:     chapters,
	}, nil
}

func loadChapterFile(fsys fs.FS, filePath string) ([]model.Question, error) {
	data, err := fs.ReadFile(fsys, filePath)
	if err != nil {
		return []model.Question{}, err
	}
	var questions []model.Question
	if err := json.Unmarshal(data, &questions); err != nil {
		return []model.Question{}, fmt.Errorf("解析 %s 失败: %w", filePath, err)
	}
	return questions, nil
}

func detectMaxChapter(fsys fs.FS, dirPath string) int {
	for i := 0; ; i++ {
		if _, err := fs.ReadFile(fsys, dirPath+"/"+strconv.Itoa(i)+".json"); err != nil {
			return i - 1
		}
	}
}

// ensureUserCustomLoaded 确保指定用户的自定义题库已从磁盘载入其隔离命名空间。
func (r *BankRepo) ensureUserCustomLoaded(userID string) error {
	if userID == "" {
		return nil
	}
	r.mu.RLock()
	loaded := r.userLoaded[userID]
	r.mu.RUnlock()
	if loaded {
		return nil
	}

	loadedBanks := make(map[string]*model.Bank)
	err := r.store.WithUserRLock(userID, func() error {
		files, listErr := r.store.ListFilesUnchecked(userID, CustomBankSubDir)
		if listErr != nil {
			return listErr
		}
		for _, name := range files {
			if !strings.HasSuffix(name, ".json") {
				continue
			}
			var payload model.CustomBankPayload
			if loadErr := r.store.LoadJSONUnchecked(userID, CustomBankSubDir, name, &payload); loadErr != nil {
				hlog.Warnf("读取用户 %s 自定义题库 %s 失败: %v", userID, name, loadErr)
				continue
			}
			key := strings.TrimSuffix(name, ".json")
			if payload.Chapters == nil {
				payload.Chapters = make(map[string][]model.Question)
			}
			bank := &model.Bank{
				Key:          key,
				Name:         payload.Meta.CourseName,
				Category:     "自定义",
				Custom:       true,
				MaxChapter:   model.MaxChapterKey(payload.Chapters),
				ChapterNames: payload.Meta.ChapterNames,
				Chapters:     payload.Chapters,
			}
			bank.PopulateIndices()
			loadedBanks[key] = bank
		}
		return nil
	})
	if err != nil {
		return err
	}

	r.mu.Lock()
	if !r.userLoaded[userID] {
		r.userBanks[userID] = loadedBanks
		r.userLoaded[userID] = true
	}
	r.mu.Unlock()
	return nil
}

// ListForUser 返回内置题库 + 该用户专属的自定义题库（严格按用户隔离）。
func (r *BankRepo) ListForUser(userID string) ([]*model.Bank, error) {
	if userID != "" {
		if err := r.ensureUserCustomLoaded(userID); err != nil {
			return nil, err
		}
	}

	r.mu.RLock()
	defer r.mu.RUnlock()

	result := make([]*model.Bank, 0, len(r.builtinKeys)+len(r.userBanks[userID]))
	for _, key := range r.builtinKeys {
		result = append(result, r.builtin[key])
	}

	if userID != "" {
		customs := make([]*model.Bank, 0, len(r.userBanks[userID]))
		for _, bank := range r.userBanks[userID] {
			customs = append(customs, bank)
		}
		sort.Slice(customs, func(i, j int) bool {
			if customs[i].Name == customs[j].Name {
				return customs[i].Key < customs[j].Key
			}
			return customs[i].Name < customs[j].Name
		})
		result = append(result, customs...)
	}
	return result, nil
}

// GetForUser 查找指定用户可见的题库（先查内置题库，再查该用户专属自定义题库）。
func (r *BankRepo) GetForUser(userID, courseKey string) (*model.Bank, bool) {
	r.mu.RLock()
	if b, ok := r.builtin[courseKey]; ok {
		r.mu.RUnlock()
		return b, true
	}
	r.mu.RUnlock()

	if userID == "" || !strings.HasPrefix(courseKey, "custom_") {
		return nil, false
	}
	_ = r.ensureUserCustomLoaded(userID)

	r.mu.RLock()
	defer r.mu.RUnlock()
	b, ok := r.userBanks[userID][courseKey]
	return b, ok
}

// LookupQuestion 按 用户/课程/章节/索引 查找题目，用于服务端安全判分。
func (r *BankRepo) LookupQuestion(userID, courseKey, chapterKey string, index int) (model.Question, bool) {
	bank, ok := r.GetForUser(userID, courseKey)
	if !ok {
		return model.Question{}, false
	}
	return bank.Lookup(chapterKey, index)
}

// LoadCustomPayload 从磁盘读取指定用户的自定义题库完整载荷。
func (r *BankRepo) LoadCustomPayload(userID, courseKey string) (*model.CustomBankPayload, error) {
	if !strings.HasPrefix(courseKey, "custom_") {
		return nil, model.BadRequest("只能访问自定义题库")
	}
	path, err := r.store.SafePath(userID, CustomBankSubDir, courseKey+".json")
	if err != nil {
		return nil, err
	}
	var payload model.CustomBankPayload
	err = r.store.WithUserRLock(userID, func() error {
		if _, statErr := os.Stat(path); os.IsNotExist(statErr) {
			return model.NotFound("自定义题库不存在")
		}
		return r.store.LoadJSONUnchecked(userID, CustomBankSubDir, courseKey+".json", &payload)
	})
	if err != nil {
		return nil, err
	}
	if payload.Chapters == nil {
		payload.Chapters = make(map[string][]model.Question)
	}
	payload.Meta.CourseKey = courseKey
	return &payload, nil
}

// SaveCustomPayload 原子落盘并同步刷新该用户的内存题库缓存。
func (r *BankRepo) SaveCustomPayload(userID, courseKey string, payload *model.CustomBankPayload) (*model.Bank, error) {
	if !strings.HasPrefix(courseKey, "custom_") {
		return nil, model.BadRequest("内置题库不能覆盖")
	}
	_ = r.ensureUserCustomLoaded(userID)

	if err := r.store.SaveJSON(userID, CustomBankSubDir, courseKey+".json", payload); err != nil {
		return nil, model.InternalError("保存自定义题库文件失败", err)
	}

	bank := &model.Bank{
		Key:          courseKey,
		Name:         payload.Meta.CourseName,
		Category:     "自定义",
		Custom:       true,
		MaxChapter:   model.MaxChapterKey(payload.Chapters),
		ChapterNames: payload.Meta.ChapterNames,
		Chapters:     payload.Chapters,
	}
	bank.PopulateIndices()

	r.mu.Lock()
	if r.userBanks[userID] == nil {
		r.userBanks[userID] = make(map[string]*model.Bank)
	}
	r.userBanks[userID][courseKey] = bank
	r.userLoaded[userID] = true
	r.mu.Unlock()

	return bank, nil
}

// DeleteCustomBank 删除指定用户的自定义题库文件并移除其内存缓存。
func (r *BankRepo) DeleteCustomBank(userID, courseKey string) error {
	if !strings.HasPrefix(courseKey, "custom_") {
		return model.BadRequest("内置题库不能删除")
	}
	_ = r.ensureUserCustomLoaded(userID)

	if err := r.store.WithUserLock(userID, func() error {
		return r.store.RemoveFileUnchecked(userID, CustomBankSubDir, courseKey+".json")
	}); err != nil {
		return model.InternalError("删除题库文件失败", err)
	}

	r.mu.Lock()
	if m := r.userBanks[userID]; m != nil {
		delete(m, courseKey)
	}
	r.mu.Unlock()
	return nil
}
