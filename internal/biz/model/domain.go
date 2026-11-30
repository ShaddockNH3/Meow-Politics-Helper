package model

import (
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

var (
	userIDPattern  = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
	bankKeyPattern = regexp.MustCompile(`^[a-z0-9_-]+$`)
)

// DefaultGeneratePrompt 是提供给外部 AI 对话生成题库 JSON 的标准提示词。
const DefaultGeneratePrompt = `你是一个严谨的题库生成器。请从用户提供的材料中生成适合刷题的选择题。

重要边界：
- “参考资料”才是出题依据。
- 本提示词里的字段名、JSON 示例、输出要求都不是参考资料，绝对不能围绕 question_number、question_type、options、correct_answer 等格式字段出题。
- 如果参考资料是一篇文章、课文、讲义或摘录，题目必须考察该资料的内容本身，而不是考察 JSON 格式。

输出要求：
1. 只输出 JSON，不要 Markdown，不要解释，不要代码块。
2. 顶层必须是一个 JSON 数组。
3. 每个题目对象必须严格包含 question_number、question_type、question_text、options、correct_answer。
4. question_type 只能是 "单选题"、"多选题" 或 "不定项"。
5. options 是对象，键只能使用 A、B、C、D、E，值为非空选项文本。
6. correct_answer 是字符串：单选如 "A"，多选如 "AB"，必须只包含 options 中存在的键。
7. 不要编造材料中没有依据的事实。材料不足时少出题，不要硬凑。
8. 题目不要重复，选项不要重复。
9. 默认生成 20-30 题；如果用户指定题量，以用户要求为准。

示例输出：
[
  {
    "question_number": "AI-001",
    "question_type": "单选题",
    "question_text": "题干文本",
    "options": {
      "A": "选项A",
      "B": "选项B",
      "C": "选项C",
      "D": "选项D"
    },
    "correct_answer": "A"
  }
]`

// ValidateUserID 校验用户 ID：1-50 位字母、数字、下划线或短横线，不含首尾空白。
func ValidateUserID(userID string) error {
	if strings.TrimSpace(userID) != userID || userID == "" || len(userID) > 50 {
		return BadRequest("用户ID长度需为 1-50，且不能包含首尾空格")
	}
	if !userIDPattern.MatchString(userID) {
		return BadRequest("用户ID只能包含字母、数字、下划线和短横线")
	}
	return nil
}

// IsValidBankKey 校验内置题库标识是否合法。
func IsValidBankKey(key string) bool {
	return bankKeyPattern.MatchString(key)
}

// Question 是一道选择题的领域实体。
type Question struct {
	QuestionNumber     string            `json:"question_number"`
	QuestionType       string            `json:"question_type"` // "单选题" / "多选题" / "不定项"
	QuestionText       string            `json:"question_text"`
	Options            map[string]string `json:"options"`
	CorrectAnswer      string            `json:"correct_answer"`
	OriginalChapterKey string            `json:"-"`
	OriginalIndex      int               `json:"-"`
}

// BankMetaFile 是内置题库目录下 meta.json 的配置结构。
type BankMetaFile struct {
	Key          string            `json:"key"`
	Name         string            `json:"name"`
	Category     string            `json:"category,omitempty"`
	MaxChapter   *int              `json:"max_chapter,omitempty"`
	ChapterNames map[string]string `json:"chapter_names,omitempty"`
}

// BankMeta 是自定义题库 JSON 文件中的元信息（与历史版本完全兼容）。
type BankMeta struct {
	CourseKey     string            `json:"course_key"`
	CourseName    string            `json:"course_name"`
	ChapterCount  int               `json:"chapter_count"`
	QuestionCount int               `json:"question_count"`
	ChapterNames  map[string]string `json:"chapter_names,omitempty"`
	CreatedAt     string            `json:"created_at,omitempty"`
	UpdatedAt     string            `json:"updated_at,omitempty"`
}

// CustomBankPayload 是用户自定义题库落盘 JSON 结构。
type CustomBankPayload struct {
	Meta     BankMeta              `json:"meta"`
	Chapters map[string][]Question `json:"chapters"`
}

// Bank 表示内存中的一个题库实体（内置或用户自定义）。
type Bank struct {
	Key          string
	Name         string
	Category     string
	Custom       bool
	MaxChapter   int
	ChapterNames map[string]string
	Chapters     map[string][]Question
}

// PopulateIndices 为所有章节内题目补齐反查索引，并返回深拷贝安全副本或就地规范化。
func (b *Bank) PopulateIndices() {
	for chapterKey, questions := range b.Chapters {
		for idx := range questions {
			questions[idx].OriginalChapterKey = chapterKey
			questions[idx].OriginalIndex = idx
		}
	}
}

// QuestionCount 返回题库总题数。
func (b *Bank) QuestionCount() int {
	total := 0
	for _, questions := range b.Chapters {
		total += len(questions)
	}
	return total
}

// Lookup 按章节键和索引查找题目。
func (b *Bank) Lookup(chapterKey string, index int) (Question, bool) {
	questions, ok := b.Chapters[chapterKey]
	if !ok || index < 0 || index >= len(questions) {
		return Question{}, false
	}
	return questions[index], true
}

// ChapterNamesList 将章节名映射展开为按章节号 0..MaxChapter 排列的切片。
func (b *Bank) ChapterNamesList() []string {
	if len(b.ChapterNames) == 0 {
		return nil
	}
	names := make([]string, b.MaxChapter+1)
	for i := 0; i <= b.MaxChapter; i++ {
		key := strconv.Itoa(i)
		if name := strings.TrimSpace(b.ChapterNames[key]); name != "" {
			names[i] = name
		}
	}
	return names
}

// ResolveCategory 推断课程分类名称（用于前端分组标签展示）。
func (b *Bank) ResolveCategory() string {
	if b.Custom {
		return "自定义"
	}
	if c := strings.TrimSpace(b.Category); c != "" {
		return c
	}
	switch {
	case strings.Contains(b.Name, "毛概") || strings.HasPrefix(b.Key, "maogai"):
		return "毛概"
	case strings.Contains(b.Name, "习概") || strings.HasPrefix(b.Key, "xigai"):
		return "习概"
	default:
		return "内置"
	}
}

// IncorrectQuestion 是一条用户错题记录（兼容历史持久化 JSON）。
type IncorrectQuestion struct {
	Course          string            `json:"course,omitempty"`
	QuestionNumber  string            `json:"question_number"`
	QuestionType    string            `json:"question_type"`
	QuestionText    string            `json:"question_text"`
	Options         map[string]string `json:"options"`
	CorrectAnswer   string            `json:"correct_answer"`
	OriginalChapter string            `json:"original_chapter"`
	UserAnswer      string            `json:"user_answer,omitempty"`
	Timestamp       time.Time         `json:"timestamp"`
	DeletedAt       time.Time         `json:"deleted_at,omitempty"`
}

// QuestionStat 是一道题的累计作答统计。
type QuestionStat struct {
	CourseKey              string    `json:"course_key,omitempty"`
	OriginalChapterKey     string    `json:"original_chapter_key"`
	OriginalQuestionNumber string    `json:"original_question_number"`
	CorrectCount           int       `json:"correct_count"`
	ErrorCount             int       `json:"error_count"`
	LastAnswered           time.Time `json:"last_answered"`
}

// SessionMode 标识用户当前练习模式。
type SessionMode string

const (
	ModeReview          SessionMode = "review"
	ModeQuiz            SessionMode = "quiz"
	ModeIncorrectReview SessionMode = "incorrect_review"
)

// QuizSession 表示单个用户的内存会话快照。
type QuizSession struct {
	UserID               string
	Mode                 SessionMode
	Course               string
	CurrentQuestions     []OutputQuestion
	CurrentQuestionIndex int
	UpdatedAt            time.Time
}

// NetworkAddress 描述一个局域网可访问网卡地址。
type NetworkAddress struct {
	Name           string `json:"name"`
	InterfaceIndex int    `json:"interface_index"`
	IP             string `json:"ip"`
	URL            string `json:"url"`
}

// SanitizeCustomKey 将任意字符串清洗为合法的 custom_ 前缀题库键。
func SanitizeCustomKey(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	var b strings.Builder
	lastUnderscore := false
	for _, r := range value {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			lastUnderscore = false
			continue
		}
		if !lastUnderscore {
			b.WriteByte('_')
			lastUnderscore = true
		}
	}
	key := strings.Trim(b.String(), "_")
	if key == "" {
		key = fmt.Sprintf("import_%d", time.Now().Unix())
	}
	if !strings.HasPrefix(key, "custom_") {
		key = "custom_" + key
	}
	return key
}

// ParseIndex 尽力把字符串解析为非负章节序号，失败返回 0。
func ParseIndex(value string) int {
	n, err := strconv.Atoi(strings.TrimSpace(value))
	if err != nil || n < 0 {
		return 0
	}
	return n
}

// NextChapterKey 返回下一个可用章节键（现有最大章节号 + 1）。
func NextChapterKey(chapters map[string][]Question) string {
	max := -1
	for key := range chapters {
		if n, err := strconv.Atoi(strings.TrimSpace(key)); err == nil && n > max {
			max = n
		}
	}
	return strconv.Itoa(max + 1)
}

// MaxChapterKey 返回现有最大章节号。
func MaxChapterKey(chapters map[string][]Question) int {
	max := 0
	for key := range chapters {
		if n := ParseIndex(key); n > max {
			max = n
		}
	}
	return max
}

// NormalizeAnswer 规范化答案字母（去空格/逗号、转大写、按字母序去重排序）。
func NormalizeAnswer(answer string) string {
	seen := make(map[rune]bool, 5)
	letters := make([]string, 0, 5)
	for _, r := range strings.ToUpper(strings.TrimSpace(answer)) {
		if r == ' ' || r == '\t' || r == ',' || r == '，' || r == '、' {
			continue
		}
		if !seen[r] {
			seen[r] = true
			letters = append(letters, string(r))
		}
	}
	sort.Strings(letters)
	return strings.Join(letters, "")
}

// IsCorrect 判断用户作答是否与标准答案等价（忽略字母顺序、空白与大小写）。
func IsCorrect(q Question, userAnswer string) bool {
	want := NormalizeAnswer(q.CorrectAnswer)
	got := NormalizeAnswer(userAnswer)
	return want != "" && got == want
}

// AnswerMatchesOptions 校验答案中的每个字母是否都在题目选项中。
func AnswerMatchesOptions(answer string, options map[string]string) bool {
	if answer == "" {
		return false
	}
	for _, r := range answer {
		if _, ok := options[string(r)]; !ok {
			return false
		}
	}
	return true
}

// SelectQuestions 按章节与顺序要求筛选题目。
func SelectQuestions(bank *Bank, chapterChoices []string, orderChoice string) []Question {
	if bank == nil {
		return nil
	}
	isSelectAll := false
	for _, choice := range chapterChoices {
		c := strings.ToLower(strings.TrimSpace(choice))
		if c == "all" || c == "9" {
			isSelectAll = true
			break
		}
	}

	var chapterKeys []string
	if isSelectAll {
		for i := 0; i <= bank.MaxChapter; i++ {
			chapterKeys = append(chapterKeys, strconv.Itoa(i))
		}
	} else {
		seen := make(map[string]bool, len(chapterChoices))
		for _, choice := range chapterChoices {
			choice = strings.TrimSpace(choice)
			if _, err := strconv.Atoi(choice); err != nil || seen[choice] {
				continue
			}
			if _, ok := bank.Chapters[choice]; ok {
				seen[choice] = true
				chapterKeys = append(chapterKeys, choice)
			}
		}
	}

	var selected []Question
	for _, key := range chapterKeys {
		selected = append(selected, bank.Chapters[key]...)
	}
	if len(selected) == 0 {
		return []Question{}
	}
	if orderChoice == "random" || orderChoice == "1" {
		Shuffle(selected)
	}
	return selected
}

// Shuffle 使用并发安全的 Go 1.22+ math/rand/v2 随机打乱切片。
func Shuffle[T any](items []T) {
	rand.Shuffle(len(items), func(i, j int) {
		items[i], items[j] = items[j], items[i]
	})
}

// ParseQuizQuestionID 解析形如 "quiz_<course>_<chapter>_<index>" 的题目定位符。
func ParseQuizQuestionID(id string) (courseKey, chapterKey string, index int, err error) {
	if !strings.HasPrefix(id, "quiz_") {
		return "", "", 0, BadRequestf("无效的题目ID格式: %s", id)
	}
	raw := strings.TrimPrefix(id, "quiz_")
	parts := strings.Split(raw, "_")
	if len(parts) < 3 {
		return "", "", 0, BadRequestf("无法从题目ID %s 解析课程与章节信息", id)
	}
	courseKey = strings.Join(parts[:len(parts)-2], "_")
	chapterKey = parts[len(parts)-2]
	index, convErr := strconv.Atoi(parts[len(parts)-1])
	if convErr != nil || index < 0 || courseKey == "" || chapterKey == "" {
		return "", "", 0, BadRequestf("题目ID %s 中的索引不合法", id)
	}
	return courseKey, chapterKey, index, nil
}

// ParseQuestionsJSON 兼容解析多种题库 JSON 文本并清洗标准化。
func ParseQuestionsJSON(text string) ([]Question, error) {
	text = strings.TrimSpace(text)
	text = strings.TrimPrefix(text, "```json")
	text = strings.TrimPrefix(text, "```JSON")
	text = strings.TrimPrefix(text, "```")
	text = strings.TrimSuffix(text, "```")
	text = strings.TrimSpace(text)

	if start, end := strings.Index(text, "["), strings.LastIndex(text, "]"); start >= 0 && end > start && !strings.HasPrefix(text, "{") {
		text = text[start : end+1]
	}

	questions, err := decodeQuestions([]byte(text))
	if err != nil {
		return nil, BadRequestf("内容不是合法的题库 JSON: %v", err)
	}
	return NormalizeQuestionList(questions)
}

// NormalizeQuestionList 清洗并规范化题目切片。
func NormalizeQuestionList(questions []Question) ([]Question, error) {
	cleaned := make([]Question, 0, len(questions))
	seen := make(map[string]bool, len(questions))
	for i, q := range questions {
		q.QuestionText = strings.TrimSpace(q.QuestionText)
		q.CorrectAnswer = NormalizeAnswer(q.CorrectAnswer)
		if q.QuestionText == "" || len(q.Options) < 2 || q.CorrectAnswer == "" {
			continue
		}
		if seen[q.QuestionText] {
			continue
		}
		seen[q.QuestionText] = true

		options := make(map[string]string, len(q.Options))
		for key, value := range q.Options {
			key = strings.ToUpper(strings.TrimSpace(key))
			value = strings.TrimSpace(value)
			if key == "" || value == "" {
				continue
			}
			options[key] = value
		}
		q.Options = options
		if len(q.Options) < 2 || !AnswerMatchesOptions(q.CorrectAnswer, q.Options) {
			continue
		}
		q.QuestionNumber = strings.TrimSpace(q.QuestionNumber)
		if q.QuestionNumber == "" {
			q.QuestionNumber = fmt.Sprintf("IMPORT-%03d", i+1)
		}
		switch {
		case strings.Contains(q.QuestionType, "不定项"):
			q.QuestionType = "不定项"
		case strings.Contains(q.QuestionType, "多选") || len([]rune(q.CorrectAnswer)) > 1:
			q.QuestionType = "多选题"
		default:
			q.QuestionType = "单选题"
		}
		cleaned = append(cleaned, q)
	}
	if len(cleaned) == 0 {
		return nil, BadRequest("没有可用题目：请检查题干、至少两个非空选项以及合法答案字段")
	}
	return cleaned, nil
}

func decodeQuestions(data []byte) ([]Question, error) {
	var questions []Question
	if err := json.Unmarshal(data, &questions); err == nil && len(questions) > 0 && questions[0].QuestionText != "" {
		return questions, nil
	}
	var rawItems []json.RawMessage
	if err := json.Unmarshal(data, &rawItems); err != nil {
		var wrapper map[string]json.RawMessage
		if wrapperErr := json.Unmarshal(data, &wrapper); wrapperErr != nil {
			return nil, err
		}
		for _, key := range []string{"questions", "data", "items"} {
			if raw, ok := wrapper[key]; ok {
				if arrayErr := json.Unmarshal(raw, &rawItems); arrayErr != nil {
					return nil, arrayErr
				}
				break
			}
		}
	}
	questions = make([]Question, 0, len(rawItems))
	for _, raw := range rawItems {
		if q, err := decodeFlexibleQuestion(raw); err == nil {
			questions = append(questions, q)
		}
	}
	if len(questions) == 0 {
		return nil, fmt.Errorf("未找到可解析的题目对象")
	}
	return questions, nil
}

func decodeFlexibleQuestion(data []byte) (Question, error) {
	var raw map[string]any
	if err := json.Unmarshal(data, &raw); err != nil {
		return Question{}, err
	}
	q := Question{
		QuestionNumber: scalarString(raw["question_number"]),
		QuestionType:   scalarString(raw["question_type"]),
		QuestionText:   scalarString(raw["question_text"]),
		CorrectAnswer:  scalarString(raw["correct_answer"]),
		Options:        normalizeFlexibleOptions(raw["options"]),
	}
	if q.QuestionText == "" {
		q.QuestionText = scalarString(raw["question"])
	}
	if q.CorrectAnswer == "" {
		q.CorrectAnswer = scalarString(raw["answer"])
	}
	return q, nil
}

func scalarString(value any) string {
	switch typed := value.(type) {
	case string:
		return typed
	case float64:
		return fmt.Sprintf("%g", typed)
	case json.Number:
		return typed.String()
	default:
		return ""
	}
}

func normalizeFlexibleOptions(value any) map[string]string {
	options := make(map[string]string)
	switch typed := value.(type) {
	case map[string]any:
		for key, item := range typed {
			if text := scalarString(item); text != "" {
				options[strings.ToUpper(strings.TrimSpace(key))] = text
			}
		}
	case []any:
		for index, item := range typed {
			if index >= 5 {
				break
			}
			if text := scalarString(item); text != "" {
				options[string(rune('A'+index))] = text
			}
		}
	}
	return options
}
