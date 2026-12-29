package model

import (
	"strings"
	"testing"
)

func TestValidateUserID(t *testing.T) {
	valid := []string{"cat", "cat_123", "Cat-Lover", "a", strings.Repeat("x", 50)}
	invalid := []string{"", " spaces", "sp ", "中文", "../etc", "a/b", strings.Repeat("x", 51)}
	for _, id := range valid {
		if err := ValidateUserID(id); err != nil {
			t.Errorf("ValidateUserID(%q) 应通过，实际报错: %v", id, err)
		}
	}
	for _, id := range invalid {
		if err := ValidateUserID(id); err == nil {
			t.Errorf("ValidateUserID(%q) 应拒绝，但通过了", id)
		}
	}
}

func TestParseQuestionsJSONAndNormalize(t *testing.T) {
	cases := []string{
		`[{"question_number":"1","question_type":"单选题","question_text":"题干","options":{"A":"甲","B":"乙"},"correct_answer":"A"}]`,
		"```json\n[{\"question_number\":\"1\",\"question_type\":\"不定项\",\"question_text\":\"题干\",\"options\":{\"A\":\"甲\",\"B\":\"乙\"},\"correct_answer\":\"a\"}]\n```",
		`[{"question":"题干","answer":"ba","options":["甲","乙","丙"]}]`,
		`{"questions":[{"question_number":"1","question_type":"单选题","question_text":"题干","options":{"A":"甲","B":"乙"},"correct_answer":"a"}]}`,
	}
	for idx, raw := range cases {
		list, err := ParseQuestionsJSON(raw)
		if err != nil {
			t.Fatalf("case %d 解析失败: %v", idx, err)
		}
		if len(list) != 1 {
			t.Fatalf("case %d 应解析出 1 题，实际 %d", idx, len(list))
		}
	}

	// 不定项类型必须保留，不被改写为单选或多选
	indefinite, err := NormalizeQuestionList([]Question{
		{QuestionNumber: "1", QuestionType: "不定项选择题", QuestionText: "Q1", Options: map[string]string{"A": "1", "B": "2"}, CorrectAnswer: "A"},
		{QuestionNumber: "2", QuestionType: "不定项", QuestionText: "Q2", Options: map[string]string{"A": "1", "B": "2", "C": "3"}, CorrectAnswer: "ca"},
	})
	if err != nil {
		t.Fatalf("NormalizeQuestionList 失败: %v", err)
	}
	if indefinite[0].QuestionType != "不定项" || indefinite[1].QuestionType != "不定项" || indefinite[1].CorrectAnswer != "AC" {
		t.Fatalf("不定项规范化结果异常: %+v", indefinite)
	}
}

func TestIsCorrectAndSelectQuestions(t *testing.T) {
	q := Question{CorrectAnswer: "AC", Options: map[string]string{"A": "1", "B": "2", "C": "3"}}
	if !IsCorrect(q, "ca") || !IsCorrect(q, " A, c ") || IsCorrect(q, "A") || IsCorrect(q, "") {
		t.Fatal("IsCorrect 判分结果不符合预期")
	}

	bank := &Bank{
		Key:        "demo",
		MaxChapter: 1,
		Chapters: map[string][]Question{
			"0": {{QuestionNumber: "1", QuestionText: "Q0", Options: map[string]string{"A": "1", "B": "2"}, CorrectAnswer: "A"}},
			"1": {{QuestionNumber: "1", QuestionText: "Q1", Options: map[string]string{"A": "1", "B": "2"}, CorrectAnswer: "B"}},
		},
	}
	bank.PopulateIndices()
	all := SelectQuestions(bank, []string{"all"}, "sequential")
	if len(all) != 2 || all[0].QuestionText != "Q0" || all[1].QuestionText != "Q1" {
		t.Fatalf("全选章节顺序不正确: %+v", all)
	}

	// 回归 P0-1：18 章题库选择章节 "9" 必须仅返回第 9 章，不得误判为全选
	chapters18 := make(map[string][]Question, 18)
	for i := 0; i < 18; i++ {
		key := string(rune('0' + i))
		if i >= 10 {
			key = "1" + string(rune('0'+(i-10)))
		}
		chapters18[key] = []Question{
			{QuestionNumber: "1", QuestionText: "CH-" + key, Options: map[string]string{"A": "1", "B": "2"}, CorrectAnswer: "A"},
		}
	}
	bank18 := &Bank{Key: "xigai_test", MaxChapter: 17, Chapters: chapters18}
	bank18.PopulateIndices()
	ch9 := SelectQuestions(bank18, []string{"9"}, "sequential")
	if len(ch9) != 1 || ch9[0].QuestionText != "CH-9" {
		t.Fatalf("选择章节 9 应仅返回 1 道第 9 章题目，实际返回 %d 题: %+v", len(ch9), ch9)
	}
}
