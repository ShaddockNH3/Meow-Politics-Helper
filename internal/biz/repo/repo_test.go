package repo

import (
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"testing/fstest"

	"quiz/internal/biz/model"
)

func TestBuiltinBanksRealDirectory(t *testing.T) {
	// 直接校验仓库根目录 clean_outputs/ 下全部真实内置题库（含合并后的 PR #5）能否零错误加载
	fsys := os.DirFS("../../../")
	store := NewFileStore(t.TempDir())
	banks := NewBankRepo(store)
	if err := banks.LoadBuiltinFromFS(fsys, "clean_outputs"); err != nil {
		t.Fatalf("加载真实内置题库失败: %v", err)
	}
	list, err := banks.ListForUser("")
	if err != nil {
		t.Fatalf("ListForUser 失败: %v", err)
	}
	if len(list) < 5 {
		t.Fatalf("内置题库至少应有 5 门（毛概 + 3 套习概 + 考研政治真题），实际 %d", len(list))
	}
	if list[0].Key != "maogai" {
		t.Errorf("毛概应排在首位，实际首位为 %s", list[0].Key)
	}
	last := list[len(list)-1]
	if last.Key != "kaoyan_politics" {
		t.Errorf("考研政治真题应排在末尾，实际末位为 %s", last.Key)
	}
	for _, b := range list {
		if b.QuestionCount() == 0 {
			t.Errorf("内置题库 %s 题数为 0", b.Key)
		}
		if len(b.ChapterNames) == 0 {
			t.Errorf("内置题库 %s 缺少 chapter_names 元数据", b.Key)
		}
	}

	ky, ok := banks.GetForUser("", "kaoyan_politics")
	if !ok {
		t.Fatal("未找到 kaoyan_politics 内置题库")
	}
	if ky.Name != "考研政治真题" || ky.Category != "考研" || ky.MaxChapter != 23 || ky.QuestionCount() != 783 {
		t.Fatalf("kaoyan_politics 元信息异常: name=%s cat=%s max=%d count=%d", ky.Name, ky.Category, ky.MaxChapter, ky.QuestionCount())
	}
	if ky.ChapterNames["0"] != "2026年真题" || ky.ChapterNames["23"] != "2003年真题" {
		t.Fatalf("kaoyan_politics 章节应按 2026->2003 逆序排列，实际 0=%q 23=%q", ky.ChapterNames["0"], ky.ChapterNames["23"])
	}
	if len(ky.Chapters["0"]) != 33 || len(ky.Chapters["23"]) != 30 {
		t.Fatalf("kaoyan_politics 题数异常: 2026=%d 2003=%d", len(ky.Chapters["0"]), len(ky.Chapters["23"]))
	}
	if _, hasE := ky.Chapters["23"][15].Options["E"]; !hasE {
		t.Fatalf("2003 年第 16 题（多选）应包含选项 E: %+v", ky.Chapters["23"][15].Options)
	}
	if !model.IsCorrect(ky.Chapters["23"][15], "E, C, B, A") {
		t.Fatalf("五选多选题判分异常: want=%q", ky.Chapters["23"][15].CorrectAnswer)
	}
	if ky.Chapters["0"][0].Options["A"] != "①②③" || strings.Contains(ky.Chapters["0"][0].QuestionText, "xyz") {
		t.Fatalf("2026 年第 1 题圈号异常: text=%q optA=%q", ky.Chapters["0"][0].QuestionText, ky.Chapters["0"][0].Options["A"])
	}
}

func TestUserCustomBankIsolation(t *testing.T) {
	store := NewFileStore(t.TempDir())
	banks := NewBankRepo(store)
	_ = banks.LoadBuiltinFromFS(fstest.MapFS{
		"clean_outputs/maogai/meta.json": &fstest.MapFile{Data: []byte(`{"key":"maogai","name":"毛概"}`)},
		"clean_outputs/maogai/0.json":    &fstest.MapFile{Data: []byte(`[{"question_number":"1","question_type":"单选题","question_text":"内置题","options":{"A":"1","B":"2"},"correct_answer":"A"}]`)},
	}, "clean_outputs")

	// 用户 alice 与 bob 各自创建同名 custom_test，互不串库、互不覆盖
	_, err := banks.SaveCustomPayload("alice", "custom_test", &model.CustomBankPayload{
		Meta: model.BankMeta{CourseKey: "custom_test", CourseName: "Alice专属题库"},
		Chapters: map[string][]model.Question{
			"0": {{QuestionNumber: "1", QuestionType: "单选题", QuestionText: "Alice的题", Options: map[string]string{"A": "甲", "B": "乙"}, CorrectAnswer: "A"}},
		},
	})
	if err != nil {
		t.Fatalf("保存 Alice 题库失败: %v", err)
	}
	_, err = banks.SaveCustomPayload("bob", "custom_test", &model.CustomBankPayload{
		Meta: model.BankMeta{CourseKey: "custom_test", CourseName: "Bob专属题库"},
		Chapters: map[string][]model.Question{
			"0": {{QuestionNumber: "1", QuestionType: "单选题", QuestionText: "Bob的题", Options: map[string]string{"A": "甲", "B": "乙"}, CorrectAnswer: "B"}},
		},
	})
	if err != nil {
		t.Fatalf("保存 Bob 题库失败: %v", err)
	}

	// 新用户 charlie 不应看到 alice 或 bob 的私有题库
	charlieList, err := banks.ListForUser("charlie")
	if err != nil {
		t.Fatal(err)
	}
	if len(charlieList) != 1 || charlieList[0].Key != "maogai" {
		t.Fatalf("Charlie 不应看到他人自定义题库，实际: %+v", charlieList)
	}

	// Bob 删除自己的 custom_test 不影响 Alice
	if err := banks.DeleteCustomBank("bob", "custom_test"); err != nil {
		t.Fatal(err)
	}
	aliceQ, ok := banks.LookupQuestion("alice", "custom_test", "0", 0)
	if !ok || aliceQ.CorrectAnswer != "A" {
		t.Fatalf("Bob 删除同名题库后不应影响 Alice 的题库: ok=%v q=%+v", ok, aliceQ)
	}
}

func TestRecordRepoCourseIsolationAndConcurrency(t *testing.T) {
	store := NewFileStore(t.TempDir())
	records := NewRecordRepo(store)

	q := model.Question{
		QuestionNumber:     "1",
		QuestionType:       "单选题",
		QuestionText:       "并发测试题",
		Options:            map[string]string{"A": "1", "B": "2"},
		CorrectAnswer:      "A",
		OriginalChapterKey: "0",
	}

	// 并发提交 20 次答案，检验用户锁无丢写、无竞态
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			course := "maogai"
			if idx%2 == 1 {
				course = "xigai_yang"
			}
			if err := records.RecordAnswer("u1", course, q, "B", false); err != nil {
				t.Errorf("并发写入失败: %v", err)
			}
		}(i)
	}
	wg.Wait()

	var stats map[string]model.QuestionStat
	if err := store.LoadJSON("u1", "", statsFileName, &stats); err != nil {
		t.Fatal(err)
	}
	if stats["maogai_0_1"].ErrorCount != 10 || stats["xigai_yang_0_1"].ErrorCount != 10 {
		t.Fatalf("跨课程并发统计应各自独立累计 10 次错误，实际: %s", fmt.Sprintf("%+v", stats))
	}
	if records.CountIncorrect("u1", "maogai") != 1 || records.CountIncorrect("u1", "xigai_yang") != 1 {
		t.Fatal("错题本应按课程独立去重保留 1 题")
	}
}
