// Package mw 提供 Hertz 中间件与全局请求校验器配置。
package mw

import (
	"github.com/cloudwego/hertz/pkg/app/server/binding"
	"github.com/cloudwego/hertz/pkg/protocol"

	"quiz/internal/biz/model"
)

// NewValidatorFunc 构建符合 Hertz v0.10+ 规范的 ValidatorFunc（配合 server.WithCustomValidatorFunc 使用）。
// 优先执行业务 DTO 的语义化 Validate() 校验以输出友好中文提示，回退执行 vd tagexpr 表达式校验。
func NewValidatorFunc() binding.ValidatorFunc {
	fallback := binding.MakeValidatorFunc(binding.DefaultValidator())
	return func(req *protocol.Request, obj any) error {
		if v, ok := obj.(model.Validatable); ok {
			if err := v.Validate(); err != nil {
				return err
			}
		}
		if fallback != nil {
			return fallback(req, obj)
		}
		return nil
	}
}
