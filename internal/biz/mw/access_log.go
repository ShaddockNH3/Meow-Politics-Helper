package mw

import (
	"context"
	"strings"
	"time"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/common/hlog"
)

// AccessLog 记录 API 请求的方法、路径、状态码、客户端 IP 与处理耗时。
func AccessLog() app.HandlerFunc {
	return func(ctx context.Context, c *app.RequestContext) {
		start := time.Now()
		c.Next(ctx)

		path := string(c.Path())
		// 跳过高频静态资源日志，保持终端清爽聚焦于业务 API
		if strings.HasPrefix(path, "/assets/") {
			return
		}
		status := c.Response.StatusCode()
		cost := time.Since(start).Round(100 * time.Microsecond)
		method := string(c.Method())
		clientIP := c.ClientIP()

		if status >= 500 {
			hlog.CtxErrorf(ctx, "[API] %s %s -> %d (%s) ip=%s", method, path, status, cost, clientIP)
		} else if status >= 400 {
			hlog.CtxWarnf(ctx, "[API] %s %s -> %d (%s) ip=%s", method, path, status, cost, clientIP)
		} else if strings.HasPrefix(path, "/api/") {
			hlog.CtxInfof(ctx, "[API] %s %s -> %d (%s) ip=%s", method, path, status, cost, clientIP)
		}
	}
}
