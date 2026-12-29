package router

import (
	"bytes"
	"encoding/json"
	"fmt"
	"testing"
	"testing/fstest"

	"github.com/cloudwego/hertz/pkg/app/server"
	"github.com/cloudwego/hertz/pkg/common/config"
	"github.com/cloudwego/hertz/pkg/common/ut"
	"github.com/cloudwego/hertz/pkg/protocol/consts"

	"quiz/internal/biz/handler"
	"quiz/internal/biz/model"
	"quiz/internal/biz/mw"
	"quiz/internal/biz/repo"
	"quiz/internal/biz/service"
)

func newTestEngine(t *testing.T) *server.Hertz {
	t.Helper()
	store := repo.NewFileStore(t.TempDir())
	_ = store.EnsureBaseDir()

	banks := repo.NewBankRepo(store)
	err := banks.LoadBuiltinFromFS(fstest.MapFS{
		"clean_outputs/maogai/meta.json": &fstest.MapFile{Data: []byte(`{"key":"maogai","name":"2025上毛概康老师","category":"毛概","chapter_names":{"0":"导论"}}`)},
		"clean_outputs/maogai/0.json":    &fstest.MapFile{Data: []byte(`[{"question_number":"1","question_type":"单选题","question_text":"测试题","options":{"A":"对","B":"错"},"correct_answer":"A"}]`)},
		"clean_outputs/xigai/meta.json":  &fstest.MapFile{Data: []byte(`{"key":"xigai","name":"18章测试","category":"习概","max_chapter":11,"chapter_names":{"9":"第九章"}}`)},
		"clean_outputs/xigai/0.json":     &fstest.MapFile{Data: []byte(`[{"question_number":"1","question_type":"单选题","question_text":"第0章","options":{"A":"对","B":"错"},"correct_answer":"A"}]`)},
		"clean_outputs/xigai/9.json":     &fstest.MapFile{Data: []byte(`[{"question_number":"1","question_type":"单选题","question_text":"第9章","options":{"A":"对","B":"错"},"correct_answer":"A"}]`)},
		"clean_outputs/xigai/10.json":    &fstest.MapFile{Data: []byte(`[{"question_number":"1","question_type":"单选题","question_text":"第10章","options":{"A":"对","B":"错"},"correct_answer":"A"}]`)},
		"clean_outputs/xigai/11.json":    &fstest.MapFile{Data: []byte(`[{"question_number":"1","question_type":"单选题","question_text":"第11章","options":{"A":"对","B":"错"},"correct_answer":"A"}]`)},
	}, "clean_outputs")
	if err != nil {
		t.Fatal(err)
	}

	records := repo.NewRecordRepo(store)
	sessions := repo.NewSessionRepo()

	hd := handler.New(
		service.NewUserService(store, records, sessions),
		service.NewBankService(banks, records),
		service.NewQuizService(banks, records, sessions),
		service.NewSystemService("0.0.0.0:8899"),
	)

	h := server.Default(
		server.WithCustomValidatorFunc(mw.NewValidatorFunc()),
	)
	webFS := fstest.MapFS{
		"index.html":        &fstest.MapFile{Data: []byte("<!doctype html><html><body>meow</body></html>")},
		"assets/app.js":     &fstest.MapFile{Data: []byte("console.log('ok')")},
	}
	if err := Register(h, webFS, hd); err != nil {
		t.Fatal(err)
	}
	return h
}

func postJSON(h *server.Hertz, path string, body any) *ut.ResponseRecorder {
	raw, _ := json.Marshal(body)
	return ut.PerformRequest(h.Engine, consts.MethodPost, path, &ut.Body{Body: bytes.NewReader(raw), Len: len(raw)},
		ut.Header{Key: "Content-Type", Value: "application/json"})
}

func TestHertzValidationRejectsEmptyAndIllegalInputs(t *testing.T) {
	h := newTestEngine(t)
	_ = config.Option{}

	// 空 JSON 请求必须被 Hertz ValidatorFunc 拦截返回 400（修复旧版 vd:"required" 静默放行问题）
	w := postJSON(h, "/api/session/init", map[string]any{})
	if w.Code != consts.StatusBadRequest {
		t.Fatalf("空 user_id 应返回 400，实际 %d: %s", w.Code, w.Body.String())
	}

	// 非法路径穿越字符必须拦截
	w = postJSON(h, "/api/session/init", map[string]any{"user_id": "../evil"})
	if w.Code != consts.StatusBadRequest {
		t.Fatalf("非法 user_id 应返回 400，实际 %d", w.Code)
	}

	// 非法 quiz_question_id 应返回 400 而非 500
	w = postJSON(h, "/api/quiz/submit", map[string]any{
		"user_id":          "cat_user",
		"quiz_question_id": "bad_id",
		"user_answer":      "A",
	})
	if w.Code != consts.StatusBadRequest {
		t.Fatalf("格式错误的 quiz_question_id 应返回 400，实际 %d: %s", w.Code, w.Body.String())
	}
}

func TestEndToEndQuizAndIncorrectFlow(t *testing.T) {
	h := newTestEngine(t)

	// 1. 初始化会话
	w := postJSON(h, "/api/session/init", map[string]any{"user_id": "cat_1"})
	if w.Code != consts.StatusOK {
		t.Fatalf("InitSession 失败: %d %s", w.Code, w.Body.String())
	}

	// 2. 启动答题模式：初始响应不应暴露 correct_answer
	w = postJSON(h, "/api/quiz/start", map[string]any{
		"user_id":        "cat_1",
		"course":         "maogai",
		"chapter_choice": []string{"0"},
		"order_choice":   "sequential",
	})
	if w.Code != consts.StatusOK {
		t.Fatalf("StartQuiz 失败: %d %s", w.Code, w.Body.String())
	}
	var startResp model.StartQuestionsResponse
	if err := json.Unmarshal(w.Body.Bytes(), &startResp); err != nil {
		t.Fatal(err)
	}
	if len(startResp.Questions) != 1 || startResp.Questions[0].CorrectAnswer != "" || startResp.Questions[0].ChapterName != "导论" {
		t.Fatalf("答题模式初始题目不应暴露答案且章节名应为导论: %+v", startResp.Questions)
	}

	// 3. 故意答错，服务端判分返回标准答案并记入错题本
	qid := startResp.Questions[0].QuizQuestionID
	w = postJSON(h, "/api/quiz/submit", map[string]any{
		"user_id":          "cat_1",
		"quiz_question_id": qid,
		"user_answer":      "B",
	})
	var subResp model.SubmitAnswerResponse
	_ = json.Unmarshal(w.Body.Bytes(), &subResp)
	if w.Code != consts.StatusOK || subResp.Correct || subResp.CorrectAnswer != "A" {
		t.Fatalf("答错判分响应异常: %d %+v", w.Code, subResp)
	}

	// 4. 查询题库列表应附带错题计数 incorrect_count = 1
	w = ut.PerformRequest(h.Engine, consts.MethodGet, "/api/courses?user_id=cat_1", nil)
	var coursesResp model.ListCoursesResponse
	_ = json.Unmarshal(w.Body.Bytes(), &coursesResp)
	var maogaiCount int
	for _, c := range coursesResp.Courses {
		if c.Key == "maogai" {
			maogaiCount = c.IncorrectCount
		}
	}
	if maogaiCount != 1 {
		t.Fatalf("课程错题计数应为 1，实际: %+v", coursesResp.Courses)
	}

	// 4.5 新增错题列表接口验证（全部与按课程筛选）
	for _, path := range []string{"/api/incorrect/list?user_id=cat_1", "/api/incorrect/list?user_id=cat_1&course=maogai"} {
		w = ut.PerformRequest(h.Engine, consts.MethodGet, path, nil)
		if w.Code != consts.StatusOK {
			t.Fatalf("GET %s 失败: %d %s", path, w.Code, w.Body.String())
		}
		var listResp model.ListIncorrectResponse
		if err := json.Unmarshal(w.Body.Bytes(), &listResp); err != nil {
			t.Fatal(err)
		}
		if listResp.Total != 1 || len(listResp.Items) != 1 || listResp.Items[0].ChapterName != "导论" || listResp.Items[0].CorrectAnswer != "A" || listResp.Items[0].UserAnswer != "B" {
			t.Fatalf("GET %s 返回异常: %+v", path, listResp)
		}
	}

	// 5. 错题回顾答对并开启 auto_delete，应自动移出错题本
	w = postJSON(h, "/api/incorrect/start", map[string]any{"user_id": "cat_1", "course": "maogai"})
	var incStart model.StartQuestionsResponse
	_ = json.Unmarshal(w.Body.Bytes(), &incStart)
	if len(incStart.Questions) != 1 || incStart.Questions[0].CorrectAnswer != "" {
		t.Fatalf("错题回顾启动异常: %+v", incStart)
	}

	w = postJSON(h, "/api/incorrect/submit", map[string]any{
		"user_id":                  "cat_1",
		"course":                   "maogai",
		"original_chapter":         "0",
		"original_question_number": "1",
		"user_answer":              "A",
		"auto_delete":              true,
	})
	var incSub model.SubmitAnswerResponse
	_ = json.Unmarshal(w.Body.Bytes(), &incSub)
	if !incSub.Correct || !incSub.AutoDeleted {
		t.Fatalf("错题回顾答对应自动移出: %+v", incSub)
	}

	w = ut.PerformRequest(h.Engine, consts.MethodGet, "/api/incorrect/list?user_id=cat_1", nil)
	var afterList model.ListIncorrectResponse
	_ = json.Unmarshal(w.Body.Bytes(), &afterList)
	if afterList.Total != 0 {
		t.Fatalf("自动移出后错题列表应为空，实际: %+v", afterList)
	}

	w = ut.PerformRequest(h.Engine, consts.MethodGet, "/api/courses?user_id=cat_1", nil)
	_ = json.Unmarshal(w.Body.Bytes(), &coursesResp)
	for _, c := range coursesResp.Courses {
		if c.Key == "maogai" && c.IncorrectCount != 0 {
			t.Fatalf("自动移出后错题计数应归零，实际: %d", c.IncorrectCount)
		}
	}
}

func TestQuizStartChapterNineNotSelectAll(t *testing.T) {
	h := newTestEngine(t)
	w := postJSON(h, "/api/quiz/start", map[string]any{
		"user_id":        "cat_ch9",
		"course":         "xigai",
		"chapter_choice": []string{"9"},
		"order_choice":   "sequential",
	})
	if w.Code != consts.StatusOK {
		t.Fatalf("StartQuiz 失败: %d %s", w.Code, w.Body.String())
	}
	var resp model.StartQuestionsResponse
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.TotalQuestions != 1 || len(resp.Questions) != 1 || resp.Questions[0].QuestionText != "第9章" {
		t.Fatalf("章节 9 筛选不应拉出全书题目: %+v", fmt.Sprintf("%+v", resp))
	}
}

func TestIncorrectDeleteRemovesItem(t *testing.T) {
	h := newTestEngine(t)
	_ = postJSON(h, "/api/session/init", map[string]any{"user_id": "cat_del"})
	w := postJSON(h, "/api/quiz/start", map[string]any{
		"user_id":        "cat_del",
		"course":         "maogai",
		"chapter_choice": []string{"0"},
		"order_choice":   "sequential",
	})
	var start model.StartQuestionsResponse
	_ = json.Unmarshal(w.Body.Bytes(), &start)
	_ = postJSON(h, "/api/quiz/submit", map[string]any{
		"user_id":          "cat_del",
		"quiz_question_id": start.Questions[0].QuizQuestionID,
		"user_answer":      "B",
	})
	w = postJSON(h, "/api/incorrect/delete", map[string]any{
		"user_id":                  "cat_del",
		"course":                   "maogai",
		"original_chapter":         "0",
		"original_question_number": "1",
	})
	if w.Code != consts.StatusNoContent {
		t.Fatalf("删除错题应返回 204，实际 %d", w.Code)
	}
	w = ut.PerformRequest(h.Engine, consts.MethodGet, "/api/incorrect/list?user_id=cat_del", nil)
	var listResp model.ListIncorrectResponse
	_ = json.Unmarshal(w.Body.Bytes(), &listResp)
	if listResp.Total != 0 {
		t.Fatalf("删除后错题列表应为空，实际: %+v", listResp)
	}
}
