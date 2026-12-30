// Package router 负责注册 Hertz 全局中间件、RESTful API 路由组与嵌入式 SPA 静态资源服务。
package router

import (
	"context"
	"io/fs"
	"mime"
	"path/filepath"
	"strings"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/cloudwego/hertz/pkg/app/server"
	"github.com/cloudwego/hertz/pkg/common/hlog"
	"github.com/cloudwego/hertz/pkg/protocol/consts"

	"quiz/internal/biz/handler"
	"quiz/internal/biz/model"
	"quiz/internal/biz/mw"
)

// Register 将中间件、业务 API 与可选的嵌入前端产物挂载到 Hertz 实例。
func Register(h *server.Hertz, webFS fs.FS, hd *handler.Handler) error {
	h.Use(mw.AccessLog())

	api := h.Group("/api")
	{
		// 系统与网络探测（规范连字符路由 + 历史路由兼容）
		api.GET("/system/info", hd.SystemInfo)
		api.GET("/network/info", hd.SystemInfo)

		// 会话与用户管理
		api.POST("/session/init", hd.InitSession)
		api.POST("/user/data/clear", hd.ClearUserData)

		// 题库管理
		api.GET("/courses", hd.ListCourses)
		api.GET("/courses/custom/detail", hd.CustomCourseDetail)
		api.POST("/courses/import-json", hd.ImportJSON)
		api.POST("/courses/custom/save", hd.SaveCustomCourse)
		api.POST("/courses/custom/delete", hd.DeleteCustomCourse)
		api.POST("/courses/delete", hd.DeleteCustomCourse)

		// 速刷模式
		api.POST("/review/start", hd.StartReview)
		api.POST("/review/next", hd.NextReviewQuestion)

		// 答题模式
		api.POST("/quiz/start", hd.StartQuiz)
		api.POST("/quiz/submit", hd.SubmitQuizAnswer)
		api.POST("/quiz/submit_answer", hd.SubmitQuizAnswer)

		// 错题回顾与错题本管理
		api.GET("/incorrect/list", hd.ListIncorrect)
		api.POST("/incorrect/start", hd.StartIncorrectReview)
		api.POST("/incorrect/submit", hd.SubmitIncorrectAnswer)
		api.POST("/incorrect/delete", hd.DeleteIncorrectQuestion)
		api.POST("/incorrect_questions/review/start", hd.StartIncorrectReview)
		api.POST("/incorrect_questions/review/submit_answer", hd.SubmitIncorrectAnswer)
		api.POST("/incorrect_questions/delete", hd.DeleteIncorrectQuestion)

		// 跨设备同步与题库只读分享码
		api.GET("/sync/status", hd.SyncStatus)
		api.POST("/sync/test", hd.SyncTest)
		api.POST("/sync/vault/create", hd.SyncCreateVault)
		api.POST("/sync/vault/recover", hd.SyncRecoverVault)
		api.POST("/sync/now", hd.SyncNow)
		api.POST("/sync/config", hd.SyncUpdateConfig)
		api.POST("/sync/disable", hd.SyncDisable)
		api.GET("/sync/recovery-code", hd.SyncRecoveryCode)
		api.GET("/sync/devices", hd.SyncListDevices)
		api.POST("/sync/devices/rename", hd.SyncRenameDevice)
		api.POST("/sync/devices/revoke", hd.SyncRevokeDevice)
		api.POST("/sync/pair/create", hd.SyncPairCreate)
		api.POST("/sync/pair/claim", hd.SyncPairClaim)
		api.GET("/sync/pair/status", hd.SyncPairStatus)
		api.POST("/sync/pair/approve", hd.SyncPairApprove)
		api.POST("/sync/pair/reject", hd.SyncPairReject)
		api.POST("/share/create", hd.ShareCreate)
		api.POST("/share/import", hd.ShareImport)
		api.GET("/share/:code", hd.SharePreview)
	}

	if webFS != nil {
		if err := registerStaticSPA(h, webFS); err != nil {
			return err
		}
	} else {
		h.NoRoute(func(_ context.Context, c *app.RequestContext) {
			if strings.HasPrefix(string(c.Path()), "/api") {
				c.JSON(consts.StatusNotFound, model.ErrorResponse{Error: "接口不存在"})
				return
			}
			c.String(consts.StatusNotFound, "Not Found")
		})
	}
	return nil
}

func registerStaticSPA(h *server.Hertz, distFS fs.FS) error {
	indexHTML, err := fs.ReadFile(distFS, "index.html")
	if err != nil {
		return err
	}
	assetsFS, err := fs.Sub(distFS, "assets")
	if err != nil {
		hlog.Warnf("未发现 web/dist/assets 子目录: %v", err)
	}

	serveIndex := func(_ context.Context, c *app.RequestContext) {
		c.Header("Cache-Control", "no-cache")
		c.Data(consts.StatusOK, "text/html; charset=utf-8", indexHTML)
	}

	h.GET("/", serveIndex)

	if assetsFS != nil {
		h.GET("/assets/*filepath", func(_ context.Context, c *app.RequestContext) {
			name := strings.TrimPrefix(c.Param("filepath"), "/")
			if name == "" || strings.Contains(name, "..") || strings.Contains(name, "\\") {
				c.String(consts.StatusBadRequest, "Bad Request")
				return
			}
			data, readErr := fs.ReadFile(assetsFS, name)
			if readErr != nil {
				c.String(consts.StatusNotFound, "File Not Found")
				return
			}
			c.Header("Cache-Control", "public, max-age=31536000, immutable")
			c.Data(consts.StatusOK, resolveContentType(name), data)
		})
	}

	h.NoRoute(func(ctx context.Context, c *app.RequestContext) {
		if strings.HasPrefix(string(c.Path()), "/api") {
			c.JSON(consts.StatusNotFound, model.ErrorResponse{Error: "接口不存在"})
			return
		}
		serveIndex(ctx, c)
	})
	return nil
}

func resolveContentType(name string) string {
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".js", ".mjs":
		return "application/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".json", ".webmanifest":
		return "application/json; charset=utf-8"
	case ".woff2":
		return "font/woff2"
	case ".woff":
		return "font/woff"
	}
	if ct := mime.TypeByExtension(ext); ct != "" {
		return ct
	}
	return "application/octet-stream"
}
