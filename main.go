// Meow-Politics-Helper（喵喵学习小助手）v5.1：本地政治刷题助手。
//
// main 仅承担配置解析、三层依赖装配（Repo -> Service -> Handler -> Router）与 Hertz 生命周期管理。
package main

import (
	"context"
	"embed"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"time"

	"github.com/cloudwego/hertz/pkg/app/server"
	"github.com/cloudwego/hertz/pkg/common/hlog"

	"quiz/internal/biz/handler"
	"quiz/internal/biz/mw"
	"quiz/internal/biz/repo"
	"quiz/internal/biz/router"
	"quiz/internal/biz/service"
	"quiz/internal/biz/sync"
)

//go:embed clean_outputs web/dist
var embeddedFS embed.FS

func main() {
	var (
		addr        = flag.String("addr", "", "HTTP 监听地址（例如 0.0.0.0:8899，优先级高于 -port）")
		port        = flag.String("port", "8899", "HTTP 监听端口")
		dataDir     = flag.String("data-dir", "user_data", "本地用户数据保存目录")
		syncURL     = flag.String("sync-url", "https://pol-quiz.attilio.cc", "默认 Cloudflare 同步服务地址")
		noBrowser   = flag.Bool("no-browser", false, "启动时不自动打开系统默认浏览器")
		showVersion = flag.Bool("version", false, "打印版本号并退出")
	)
	flag.Parse()

	if *showVersion {
		fmt.Printf("Meow-Politics-Helper v%s\n", service.AppVersion)
		return
	}

	bindAddr := strings.TrimSpace(*addr)
	if bindAddr == "" {
		bindAddr = "0.0.0.0:" + strings.TrimSpace(*port)
	}

	// 1. 数据访问层（Repository）
	fileStore := repo.NewFileStore(*dataDir)
	if err := fileStore.EnsureBaseDir(); err != nil {
		hlog.Fatalf("无法创建用户数据根目录 %s: %v", *dataDir, err)
	}

	bankRepo := repo.NewBankRepo(fileStore)
	if err := bankRepo.LoadBuiltinFromFS(embeddedFS, "clean_outputs"); err != nil {
		hlog.Fatalf("加载内置题库失败: %v", err)
	}
	recordRepo := repo.NewRecordRepo(fileStore)
	sessionRepo := repo.NewSessionRepo()

	// 2. 业务逻辑层（Service）与跨设备同步引擎
	userSvc := service.NewUserService(fileStore, recordRepo, sessionRepo)
	bankSvc := service.NewBankService(bankRepo, recordRepo)
	quizSvc := service.NewQuizService(bankRepo, recordRepo, sessionRepo)
	systemSvc := service.NewSystemService(bindAddr)

	syncMgr := sync.NewManager(fileStore, bankRepo, recordRepo, *syncURL)
	userSvc.SetSyncNotifier(syncMgr)
	bankSvc.SetSyncNotifier(syncMgr)
	quizSvc.SetSyncNotifier(syncMgr)
	syncMgr.StartBackground(15 * time.Second)
	defer syncMgr.Stop()

	// 3. 表现层与路由装配（Handler & Router）
	hd := handler.New(userSvc, bankSvc, quizSvc, systemSvc)
	hd.SetSyncManager(syncMgr)

	distFS, err := fs.Sub(embeddedFS, "web/dist")
	if err != nil {
		hlog.Fatalf("无法访问嵌入的前端产物 web/dist（请先执行 cd web && pnpm build）: %v", err)
	}

	h := server.Default(
		server.WithHostPorts(bindAddr),
		server.WithMaxRequestBodySize(20<<20),
		server.WithCustomValidatorFunc(mw.NewValidatorFunc()),
	)

	if err := router.Register(h, distFS, hd); err != nil {
		hlog.Fatalf("注册路由失败（请先构建前端产物 web/dist）: %v", err)
	}

	// 利用 Hertz Engine OnRun 钩子：确保端口真正监听就绪后再打印访问地址并拉起浏览器
	h.OnRun = append(h.OnRun, func(ctx context.Context) error {
		localURL := "http://localhost:" + systemSvc.Port()
		hlog.CtxInfof(ctx, "🐱 喵喵学习小助手 v%s 已启动，本机访问: %s", service.AppVersion, localURL)
		for _, item := range service.DetectLANAddresses(ctx, systemSvc.Port()) {
			hlog.CtxInfof(ctx, "📱 同一局域网手机访问: %s (%s)", item.URL, item.Name)
		}
		if !*noBrowser {
			go openBrowser(localURL)
		}
		return nil
	})

	h.Spin()
}

func openBrowser(url string) {
	var cmd string
	var args []string

	switch runtime.GOOS {
	case "windows":
		cmd = "cmd"
		args = []string{"/c", "start", url}
	case "darwin":
		cmd = "open"
		args = []string{url}
	default:
		if isWSL() {
			cmd = "cmd.exe"
			args = []string{"/c", "start", url}
		} else {
			cmd = "xdg-open"
			args = []string{url}
		}
	}

	if err := exec.Command(cmd, args...).Start(); err != nil {
		hlog.Warnf("自动打开浏览器失败（可手动访问 %s）: %v", url, err)
	}
}

func isWSL() bool {
	if data, err := os.ReadFile("/proc/version"); err == nil {
		return strings.Contains(strings.ToUpper(string(data)), "WSL")
	}
	return false
}
