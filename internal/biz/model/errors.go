// Package model 定义领域模型、传输对象（DTO）与业务错误类型。
package model

import (
	"errors"
	"fmt"
)

// ErrorKind 标识业务错误类别，供表现层映射为标准 HTTP 状态码。
type ErrorKind int

const (
	ErrKindBadRequest ErrorKind = iota + 1
	ErrKindNotFound
	ErrKindConflict
	ErrKindInternal
)

// AppError 是不依赖传输协议的业务层错误。
type AppError struct {
	Kind    ErrorKind
	Message string
	Cause   error
}

func (e *AppError) Error() string {
	if e == nil {
		return ""
	}
	return e.Message
}

func (e *AppError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Cause
}

func BadRequest(msg string) error {
	return &AppError{Kind: ErrKindBadRequest, Message: msg}
}

func BadRequestf(format string, args ...any) error {
	return &AppError{Kind: ErrKindBadRequest, Message: fmt.Sprintf(format, args...)}
}

func NotFound(msg string) error {
	return &AppError{Kind: ErrKindNotFound, Message: msg}
}

func NotFoundf(format string, args ...any) error {
	return &AppError{Kind: ErrKindNotFound, Message: fmt.Sprintf(format, args...)}
}

func Conflict(msg string) error {
	return &AppError{Kind: ErrKindConflict, Message: msg}
}

func InternalError(msg string, cause error) error {
	return &AppError{Kind: ErrKindInternal, Message: msg, Cause: cause}
}

// AsAppError 提取业务错误。
func AsAppError(err error) (*AppError, bool) {
	var appErr *AppError
	if errors.As(err, &appErr) {
		return appErr, true
	}
	return nil, false
}
