package model

import (
	"fmt"
	"strings"
)

// Validatable 允许请求 DTO 声明语义级参数校验，由 Hertz 自定义 ValidatorFunc 统一调用。
type Validatable interface {
	Validate() error
}

// ==================== Request DTOs ====================

// InitSessionRequest 初始化用户会话。
type InitSessionRequest struct {
	UserID string `json:"user_id" vd:"len($) >= 1 && len($) <= 50"`
}

func (r *InitSessionRequest) Validate() error {
	return ValidateUserID(r.UserID)
}

// UserOnlyRequest 仅按用户 ID 操作的请求。
type UserOnlyRequest struct {
	UserID string `json:"user_id" vd:"len($) >= 1 && len($) <= 50"`
}

func (r *UserOnlyRequest) Validate() error {
	return ValidateUserID(r.UserID)
}

// ListCoursesRequest 查询题库列表（支持可选 user_id 加载专属自定义题库与错题计数）。
type ListCoursesRequest struct {
	UserID string `query:"user_id"`
}

func (r *ListCoursesRequest) Validate() error {
	if r.UserID == "" {
		return nil
	}
	return ValidateUserID(r.UserID)
}

// CustomCourseDetailRequest 查询自定义题库详情（GET query 绑定）。
type CustomCourseDetailRequest struct {
	UserID string `query:"user_id" vd:"len($) >= 1 && len($) <= 50"`
	Course string `query:"course" vd:"len($) > 0"`
}

func (r *CustomCourseDetailRequest) Validate() error {
	if err := ValidateUserID(r.UserID); err != nil {
		return err
	}
	if !strings.HasPrefix(r.Course, "custom_") {
		return BadRequest("只能查看或编辑自定义题库")
	}
	return nil
}

// ImportJSONRequest 粘贴 JSON 导入自定义题库或追加章节。
type ImportJSONRequest struct {
	UserID       string `json:"user_id" vd:"len($) >= 1 && len($) <= 50"`
	TargetMode   string `json:"target_mode"`
	TargetCourse string `json:"target_course"`
	CourseKey    string `json:"course_key"`
	CourseName   string `json:"course_name"`
	ChapterKey   string `json:"chapter_key"`
	ChapterName  string `json:"chapter_name"`
	JSONText     string `json:"json_text" vd:"len($) > 0"`
}

func (r *ImportJSONRequest) Validate() error {
	if err := ValidateUserID(r.UserID); err != nil {
		return err
	}
	if strings.TrimSpace(r.JSONText) == "" {
		return BadRequest("请粘贴非空的题库 JSON 内容")
	}
	if r.TargetMode == "existing" && !strings.HasPrefix(strings.TrimSpace(r.TargetCourse), "custom_") {
		return BadRequest("请选择一个已有的自定义题库")
	}
	return nil
}

// SaveCustomCourseRequest 保存自定义题库编辑内容。
type SaveCustomCourseRequest struct {
	UserID       string                `json:"user_id" vd:"len($) >= 1 && len($) <= 50"`
	Course       string                `json:"course" vd:"len($) > 0"`
	CourseName   string                `json:"course_name" vd:"len($) > 0"`
	ChapterNames map[string]string     `json:"chapter_names"`
	Chapters     map[string][]Question `json:"chapters"`
	Questions    []Question            `json:"questions"`
}

func (r *SaveCustomCourseRequest) Validate() error {
	if err := ValidateUserID(r.UserID); err != nil {
		return err
	}
	if !strings.HasPrefix(r.Course, "custom_") {
		return BadRequest("内置题库不支持编辑")
	}
	if strings.TrimSpace(r.CourseName) == "" {
		return BadRequest("题库名称不能为空")
	}
	if len(r.Chapters) == 0 && len(r.Questions) == 0 {
		return BadRequest("题库至少需要保留一个章节")
	}
	return nil
}

// DeleteCustomCourseRequest 删除自定义题库。
type DeleteCustomCourseRequest struct {
	UserID string `json:"user_id" vd:"len($) >= 1 && len($) <= 50"`
	Course string `json:"course" vd:"len($) > 0"`
}

func (r *DeleteCustomCourseRequest) Validate() error {
	if err := ValidateUserID(r.UserID); err != nil {
		return err
	}
	if !strings.HasPrefix(r.Course, "custom_") {
		return BadRequest("内置题库不能删除")
	}
	return nil
}

// StartModeRequest 启动速刷或答题模式。
type StartModeRequest struct {
	UserID        string   `json:"user_id" vd:"len($) >= 1 && len($) <= 50"`
	Course        string   `json:"course" vd:"len($) > 0"`
	ChapterChoice []string `json:"chapter_choice" vd:"len($) > 0"`
	OrderChoice   string   `json:"order_choice" vd:"len($) > 0"`
}

func (r *StartModeRequest) Validate() error {
	if err := ValidateUserID(r.UserID); err != nil {
		return err
	}
	if strings.TrimSpace(r.Course) == "" {
		return BadRequest("请先选择题库")
	}
	if len(r.ChapterChoice) == 0 {
		return BadRequest("请至少选择一个章节")
	}
	if strings.TrimSpace(r.OrderChoice) == "" {
		return BadRequest("请选择出题顺序")
	}
	return nil
}

// StartIncorrectReviewRequest 启动错题回顾模式。
type StartIncorrectReviewRequest struct {
	UserID string `json:"user_id" vd:"len($) >= 1 && len($) <= 50"`
	Course string `json:"course" vd:"len($) > 0"`
}

func (r *StartIncorrectReviewRequest) Validate() error {
	if err := ValidateUserID(r.UserID); err != nil {
		return err
	}
	if strings.TrimSpace(r.Course) == "" {
		return BadRequest("请先选择题库")
	}
	return nil
}

// SubmitAnswerRequest 答题模式提交单题答案。
type SubmitAnswerRequest struct {
	UserID         string `json:"user_id" vd:"len($) >= 1 && len($) <= 50"`
	QuizQuestionID string `json:"quiz_question_id" vd:"len($) > 0"`
	UserAnswer     string `json:"user_answer" vd:"len($) > 0"`
}

func (r *SubmitAnswerRequest) Validate() error {
	if err := ValidateUserID(r.UserID); err != nil {
		return err
	}
	if strings.TrimSpace(r.QuizQuestionID) == "" {
		return BadRequest("缺少题目标识 quiz_question_id")
	}
	if NormalizeAnswer(r.UserAnswer) == "" {
		return BadRequest("请先选择答案")
	}
	return nil
}

// SubmitIncorrectAnswerRequest 错题回顾提交答案（服务端判分，可选答对自动移出）。
type SubmitIncorrectAnswerRequest struct {
	UserID                 string `json:"user_id" vd:"len($) >= 1 && len($) <= 50"`
	Course                 string `json:"course"`
	QuizQuestionID         string `json:"quiz_question_id"`
	OriginalChapter        string `json:"original_chapter"`
	OriginalQuestionNumber string `json:"original_question_number"`
	UserAnswer             string `json:"user_answer" vd:"len($) > 0"`
	AutoDelete             bool   `json:"auto_delete"`
}

func (r *SubmitIncorrectAnswerRequest) Validate() error {
	if err := ValidateUserID(r.UserID); err != nil {
		return err
	}
	if NormalizeAnswer(r.UserAnswer) == "" {
		return BadRequest("请先选择答案")
	}
	if r.QuizQuestionID == "" && (r.OriginalChapter == "" || r.OriginalQuestionNumber == "") {
		return BadRequest("缺少错题定位参数")
	}
	return nil
}

// DeleteIncorrectQuestionRequest 从错题本删除指定题目。
type DeleteIncorrectQuestionRequest struct {
	UserID                 string `json:"user_id" vd:"len($) >= 1 && len($) <= 50"`
	Course                 string `json:"course"`
	OriginalChapter        string `json:"original_chapter" vd:"len($) > 0"`
	OriginalQuestionNumber string `json:"original_question_number" vd:"len($) > 0"`
}

func (r *DeleteIncorrectQuestionRequest) Validate() error {
	if err := ValidateUserID(r.UserID); err != nil {
		return err
	}
	if strings.TrimSpace(r.OriginalChapter) == "" || strings.TrimSpace(r.OriginalQuestionNumber) == "" {
		return BadRequest("缺少章节号或题号")
	}
	return nil
}

// ListIncorrectRequest 查询错题本列表（course 为空时返回全部课程错题）。
type ListIncorrectRequest struct {
	UserID string `query:"user_id" vd:"len($) >= 1 && len($) <= 50"`
	Course string `query:"course"`
}

func (r *ListIncorrectRequest) Validate() error {
	return ValidateUserID(r.UserID)
}

// ==================== Response DTOs ====================

// ErrorResponse 统一错误响应结构。
type ErrorResponse struct {
	Error string `json:"error"`
}

// MessageResponse 通用消息响应。
type MessageResponse struct {
	Message string `json:"message"`
}

// InitSessionResponse 会话初始化响应。
type InitSessionResponse struct {
	UserID    string `json:"user_id"`
	Message   string `json:"message"`
	IsNewUser bool   `json:"is_new_user"`
}

// BankInfo 单个题库的对外摘要信息。
type BankInfo struct {
	Key            string   `json:"key"`
	Name           string   `json:"name"`
	Category       string   `json:"category"`
	MaxChapter     int      `json:"max_chapter"`
	ChapterNames   []string `json:"chapter_names,omitempty"`
	Custom         bool     `json:"custom"`
	QuestionCount  int      `json:"question_count"`
	IncorrectCount int      `json:"incorrect_count"`
}

// ListCoursesResponse 题库列表响应。
type ListCoursesResponse struct {
	Courses []BankInfo `json:"courses"`
}

// CustomCourseDetailResponse 自定义题库详情响应。
type CustomCourseDetailResponse struct {
	Meta     *BankMeta             `json:"meta"`
	Chapters map[string][]Question `json:"chapters"`
}

// ImportJSONResponse 导入 JSON 题库响应。
type ImportJSONResponse struct {
	Message    string    `json:"message"`
	Course     *BankMeta `json:"course"`
	ChapterKey string    `json:"chapter_key"`
	Questions  int       `json:"questions"`
}

// SaveCustomCourseResponse 保存自定义题库响应。
type SaveCustomCourseResponse struct {
	Message   string    `json:"message"`
	Course    *BankMeta `json:"course"`
	Questions int       `json:"questions"`
}

// IncorrectListItem 错题本管理页单条错题展示 DTO。
type IncorrectListItem struct {
	Course          string            `json:"course"`
	CourseName      string            `json:"course_name"`
	OriginalChapter string            `json:"original_chapter"`
	ChapterName     string            `json:"chapter_name"`
	QuestionNumber  string            `json:"question_number"`
	QuestionType    string            `json:"question_type"`
	QuestionText    string            `json:"question_text"`
	Options         map[string]string `json:"options"`
	CorrectAnswer   string            `json:"correct_answer"`
	UserAnswer      string            `json:"user_answer,omitempty"`
	Timestamp       string            `json:"timestamp,omitempty"`
}

// ListIncorrectResponse 错题本列表响应。
type ListIncorrectResponse struct {
	Items []IncorrectListItem `json:"items"`
	Total int                 `json:"total"`
}

// OutputQuestion 下发给前端的题目 DTO。
// 注意：答题模式与错题回顾初始下发时 CorrectAnswer 为空（omitempty），提交后由判分接口返回标准答案。
type OutputQuestion struct {
	QuizQuestionID         string            `json:"quiz_question_id"`
	DisplayNumber          int               `json:"display_number"`
	Course                 string            `json:"course"`
	OriginalChapter        string            `json:"original_chapter"`
	ChapterName            string            `json:"chapter_name,omitempty"`
	OriginalQuestionNumber string            `json:"original_question_number"`
	QuestionType           string            `json:"question_type"`
	QuestionText           string            `json:"question_text"`
	Options                map[string]string `json:"options"`
	CorrectAnswer          string            `json:"correct_answer,omitempty"`
}

// ToOutputQuestions 将领域题目切片转换为输出 DTO。
func ToOutputQuestions(questions []Question, bank *Bank, includeAnswer bool) []OutputQuestion {
	out := make([]OutputQuestion, len(questions))
	for i, q := range questions {
		ans := ""
		if includeAnswer {
			ans = q.CorrectAnswer
		}
		chName := ResolveChapterLabel(bank, q.OriginalChapterKey)
		out[i] = OutputQuestion{
			QuizQuestionID:         fmt.Sprintf("quiz_%s_%s_%d", bank.Key, q.OriginalChapterKey, q.OriginalIndex),
			DisplayNumber:          i + 1,
			Course:                 bank.Key,
			OriginalChapter:        q.OriginalChapterKey,
			ChapterName:            chName,
			OriginalQuestionNumber: q.QuestionNumber,
			QuestionType:           q.QuestionType,
			QuestionText:           q.QuestionText,
			Options:                q.Options,
			CorrectAnswer:          ans,
		}
	}
	return out
}

// IncorrectToOutputQuestions 将错题记录转换为输出 DTO。
func IncorrectToOutputQuestions(items []IncorrectQuestion, bank *Bank, fallbackCourse string, includeAnswer bool) []OutputQuestion {
	out := make([]OutputQuestion, len(items))
	for i, item := range items {
		courseKey := item.Course
		if courseKey == "" {
			courseKey = fallbackCourse
		}
		ans := ""
		if includeAnswer {
			ans = item.CorrectAnswer
		}
		out[i] = OutputQuestion{
			QuizQuestionID:         fmt.Sprintf("incorrect_%s_%s_%s_%d", courseKey, item.OriginalChapter, item.QuestionNumber, i),
			DisplayNumber:          i + 1,
			Course:                 courseKey,
			OriginalChapter:        item.OriginalChapter,
			ChapterName:            ResolveChapterLabel(bank, item.OriginalChapter),
			OriginalQuestionNumber: item.QuestionNumber,
			QuestionType:           item.QuestionType,
			QuestionText:           item.QuestionText,
			Options:                item.Options,
			CorrectAnswer:          ans,
		}
	}
	return out
}

// ResolveChapterLabel 解析章节展示名称（供 DTO 与错题列表复用）。
func ResolveChapterLabel(bank *Bank, chapterKey string) string {
	if bank != nil && len(bank.ChapterNames) > 0 {
		if name := strings.TrimSpace(bank.ChapterNames[chapterKey]); name != "" {
			return name
		}
	}
	if bank != nil && !bank.Custom && bank.MaxChapter == 0 {
		return "期末综合"
	}
	return fmt.Sprintf("第 %d 章", ParseIndex(chapterKey)+1)
}

// StartQuestionsResponse 速刷 / 答题 / 错题回顾启动响应。
type StartQuestionsResponse struct {
	Message        string           `json:"message"`
	TotalQuestions int              `json:"total_questions"`
	Questions      []OutputQuestion `json:"questions"`
}

// NextQuestionResponse 速刷逐步取题响应。
type NextQuestionResponse struct {
	Message       string          `json:"message,omitempty"`
	QuizCompleted bool            `json:"quiz_completed"`
	Question      *OutputQuestion `json:"question"`
}

// SubmitAnswerResponse 判分结果响应。
type SubmitAnswerResponse struct {
	Message       string `json:"message"`
	Correct       bool   `json:"correct"`
	CorrectAnswer string `json:"correct_answer"`
	AutoDeleted   bool   `json:"auto_deleted,omitempty"`
}

// SystemInfoResponse 系统与局域网信息响应。
type SystemInfoResponse struct {
	Version       string           `json:"version"`
	Port          string           `json:"port"`
	LocalURL      string           `json:"local_url"`
	LANURLs       []NetworkAddress `json:"lan_urls"`
	LANURLCount   int              `json:"lan_url_count"`
	Hint          string           `json:"hint"`
	DefaultPrompt string           `json:"default_prompt,omitempty"`
}
