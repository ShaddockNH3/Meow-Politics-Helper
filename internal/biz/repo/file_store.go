// Package repo 是数据访问层（Repository / DAL），唯一允许直接访问文件系统、embed.FS 与内存状态表的层级。
package repo

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"

	"quiz/internal/biz/model"
)

const maxJSONFileSize = int64(16 << 20) // 16 MiB 防御上限

// FileStore 统一管理用户目录下的文件隔离、BOM 兼容读取、原子写入与按用户并发锁。
type FileStore struct {
	baseDir string
	locksMu sync.Mutex
	locks   map[string]*sync.RWMutex
}

// NewFileStore 创建指向 baseDir 的文件仓库。
func NewFileStore(baseDir string) *FileStore {
	return &FileStore{
		baseDir: baseDir,
		locks:   make(map[string]*sync.RWMutex),
	}
}

// BaseDir 返回基础目录。
func (s *FileStore) BaseDir() string {
	return s.baseDir
}

// EnsureBaseDir 确保根数据目录存在。
func (s *FileStore) EnsureBaseDir() error {
	return os.MkdirAll(s.baseDir, 0o755)
}

func (s *FileStore) userMutex(userID string) *sync.RWMutex {
	s.locksMu.Lock()
	defer s.locksMu.Unlock()
	mu, ok := s.locks[userID]
	if !ok {
		mu = &sync.RWMutex{}
		s.locks[userID] = mu
	}
	return mu
}

// WithUserLock 在指定用户的写锁保护下执行回调，保障读-改-写原子性。
func (s *FileStore) WithUserLock(userID string, fn func() error) error {
	if err := model.ValidateUserID(userID); err != nil {
		return err
	}
	mu := s.userMutex(userID)
	mu.Lock()
	defer mu.Unlock()
	return fn()
}

// WithUserRLock 在指定用户的读锁保护下执行回调。
func (s *FileStore) WithUserRLock(userID string, fn func() error) error {
	if err := model.ValidateUserID(userID); err != nil {
		return err
	}
	mu := s.userMutex(userID)
	mu.RLock()
	defer mu.RUnlock()
	return fn()
}

// UserDir 返回经过安全校验的用户目录路径。
func (s *FileStore) UserDir(userID string) (string, error) {
	if err := model.ValidateUserID(userID); err != nil {
		return "", err
	}
	return filepath.Join(s.baseDir, userID), nil
}

// EnsureUserDir 确保用户目录存在，返回该用户是否为首次创建。
func (s *FileStore) EnsureUserDir(userID string) (isNew bool, dir string, err error) {
	dir, err = s.UserDir(userID)
	if err != nil {
		return false, "", err
	}
	err = s.WithUserLock(userID, func() error {
		if _, statErr := os.Stat(dir); os.IsNotExist(statErr) {
			isNew = true
			return os.MkdirAll(dir, 0o755)
		} else if statErr != nil {
			return statErr
		}
		return nil
	})
	return isNew, dir, err
}

// SafePath 计算用户目录（或单层子目录）下文件的安全路径，杜绝路径穿越。
func (s *FileStore) SafePath(userID, subDir, fileName string) (string, error) {
	dir, err := s.UserDir(userID)
	if err != nil {
		return "", err
	}
	if subDir != "" {
		dir = filepath.Join(dir, filepath.Base(subDir))
	}
	cleanName := filepath.Base(fileName)
	if cleanName == "." || cleanName == "/" || cleanName == "" {
		return "", model.BadRequest("非法文件名")
	}
	return filepath.Join(dir, cleanName), nil
}

// LoadJSONUnchecked 在调用方已持有用户锁时读取 JSON；文件不存在或为空时保持 target 不变。
func (s *FileStore) LoadJSONUnchecked(userID, subDir, fileName string, target any) error {
	path, err := s.SafePath(userID, subDir, fileName)
	if err != nil {
		return err
	}
	info, err := os.Stat(path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("检查文件 %s 失败: %w", filepath.Base(fileName), err)
	}
	if info.Size() > maxJSONFileSize {
		return model.BadRequestf("文件 %s 超过大小限制 (%d MiB)", filepath.Base(fileName), maxJSONFileSize>>20)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return fmt.Errorf("读取文件 %s 失败: %w", filepath.Base(fileName), err)
	}
	if len(bytes.TrimSpace(data)) == 0 {
		return nil
	}
	data = bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})
	if err := json.Unmarshal(data, target); err != nil {
		return fmt.Errorf("解析文件 %s 失败: %w", filepath.Base(fileName), err)
	}
	return nil
}

// LoadJSON 在用户读锁保护下读取 JSON。
func (s *FileStore) LoadJSON(userID, subDir, fileName string, target any) error {
	return s.WithUserRLock(userID, func() error {
		return s.LoadJSONUnchecked(userID, subDir, fileName, target)
	})
}

// SaveJSONUnchecked 在调用方已持有用户写锁时原子写入 JSON（临时文件 + Rename）。
func (s *FileStore) SaveJSONUnchecked(userID, subDir, fileName string, data any) error {
	path, err := s.SafePath(userID, subDir, fileName)
	if err != nil {
		return err
	}
	parent := filepath.Dir(path)
	if err := os.MkdirAll(parent, 0o755); err != nil {
		return fmt.Errorf("创建目录失败: %w", err)
	}
	jsonData, err := json.MarshalIndent(data, "", "  ")
	if err != nil {
		return fmt.Errorf("序列化 %s 失败: %w", filepath.Base(fileName), err)
	}

	tmp, err := os.CreateTemp(parent, "."+filepath.Base(fileName)+".tmp-*")
	if err != nil {
		return fmt.Errorf("创建临时文件失败: %w", err)
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)

	if _, err := tmp.Write(jsonData); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("写入临时文件失败: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("关闭临时文件失败: %w", err)
	}
	if err := os.Chmod(tmpName, 0o644); err != nil {
		return fmt.Errorf("设置文件权限失败: %w", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return fmt.Errorf("原子替换 %s 失败: %w", filepath.Base(fileName), err)
	}
	return nil
}

// SaveJSON 在用户写锁保护下原子保存 JSON。
func (s *FileStore) SaveJSON(userID, subDir, fileName string, data any) error {
	return s.WithUserLock(userID, func() error {
		return s.SaveJSONUnchecked(userID, subDir, fileName, data)
	})
}

// RemoveFileUnchecked 在已持有写锁时删除用户文件（不存在则忽略）。
func (s *FileStore) RemoveFileUnchecked(userID, subDir, fileName string) error {
	path, err := s.SafePath(userID, subDir, fileName)
	if err != nil {
		return err
	}
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

// ListFilesUnchecked 列出用户目录（或单层子目录）下的普通文件名。
func (s *FileStore) ListFilesUnchecked(userID, subDir string) ([]string, error) {
	dir, err := s.UserDir(userID)
	if err != nil {
		return nil, err
	}
	if subDir != "" {
		dir = filepath.Join(dir, filepath.Base(subDir))
	}
	entries, err := os.ReadDir(dir)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if !entry.IsDir() {
			names = append(names, entry.Name())
		}
	}
	return names, nil
}

// BackupRenameUnchecked 将文件重命名为 <原名>.<stamp>.bak（文件不存在时静默返回 nil）。
func (s *FileStore) BackupRenameUnchecked(userID, subDir, fileName, stamp string) error {
	path, err := s.SafePath(userID, subDir, fileName)
	if err != nil {
		return err
	}
	if _, err := os.Stat(path); err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	return os.Rename(path, path+"."+stamp+".bak")
}
