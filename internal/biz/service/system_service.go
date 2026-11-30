package service

import (
	"context"
	"net"
	"sort"
	"strings"

	"github.com/cloudwego/hertz/pkg/common/hlog"

	"quiz/internal/biz/model"
)

// AppVersion 是当前应用语义化版本号。
const AppVersion = "4.3.0"

// DefaultBindAddress 是默认 HTTP 监听地址。
const DefaultBindAddress = "0.0.0.0:8899"

// SystemService 提供运行版本、默认 AI 提示词与局域网可访问地址探测。
type SystemService struct {
	bindAddress string
}

// NewSystemService 创建系统信息服务。
func NewSystemService(bindAddress string) *SystemService {
	if strings.TrimSpace(bindAddress) == "" {
		bindAddress = DefaultBindAddress
	}
	return &SystemService{bindAddress: bindAddress}
}

// BindAddress 返回当前监听地址。
func (s *SystemService) BindAddress() string {
	return s.bindAddress
}

// Port 从监听地址解析端口号。
func (s *SystemService) Port() string {
	return ServerPort(s.bindAddress)
}

// GetSystemInfo 返回前端所需的系统运行信息与局域网访问列表。
func (s *SystemService) GetSystemInfo(ctx context.Context) *model.SystemInfoResponse {
	port := s.Port()
	lanURLs := DetectLANAddresses(ctx, port)
	return &model.SystemInfoResponse{
		Version:       AppVersion,
		Port:          port,
		LocalURL:      "http://localhost:" + port,
		LANURLs:       lanURLs,
		LANURLCount:   len(lanURLs),
		Hint:          "手机与电脑连接同一 Wi-Fi 或热点后，在手机浏览器打开任一局域网地址即可同步刷题；若无法访问，请检查系统防火墙是否放行本程序。",
		DefaultPrompt: model.DefaultGeneratePrompt,
	}
}

// ServerPort 从 host:port 中提取端口。
func ServerPort(bindAddress string) string {
	if _, port, err := net.SplitHostPort(bindAddress); err == nil && port != "" {
		return port
	}
	parts := strings.Split(bindAddress, ":")
	if len(parts) == 0 || parts[len(parts)-1] == "" {
		return "8899"
	}
	return parts[len(parts)-1]
}

// DetectLANAddresses 枚举本机所有可用局域网 IPv4 地址。
func DetectLANAddresses(ctx context.Context, port string) []model.NetworkAddress {
	interfaces, err := net.Interfaces()
	if err != nil {
		hlog.CtxWarnf(ctx, "枚举本机网卡失败: %v", err)
		return []model.NetworkAddress{}
	}

	seen := make(map[string]bool)
	addresses := make([]model.NetworkAddress, 0)
	for _, iface := range interfaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		ifaceAddrs, addrErr := iface.Addrs()
		if addrErr != nil {
			continue
		}
		for _, addr := range ifaceAddrs {
			var ip net.IP
			switch v := addr.(type) {
			case *net.IPNet:
				ip = v.IP
			case *net.IPAddr:
				ip = v.IP
			}
			if !isReachableIPv4(ip) {
				continue
			}
			ipText := ip.To4().String()
			if seen[ipText] {
				continue
			}
			seen[ipText] = true
			addresses = append(addresses, model.NetworkAddress{
				Name:           iface.Name,
				InterfaceIndex: iface.Index,
				IP:             ipText,
				URL:            "http://" + ipText + ":" + port,
			})
		}
	}
	sort.SliceStable(addresses, func(i, j int) bool {
		if addresses[i].InterfaceIndex == addresses[j].InterfaceIndex {
			return addresses[i].IP < addresses[j].IP
		}
		return addresses[i].InterfaceIndex < addresses[j].InterfaceIndex
	})
	return addresses
}

func isReachableIPv4(ip net.IP) bool {
	if ip == nil {
		return false
	}
	ipv4 := ip.To4()
	return ipv4 != nil &&
		!ip.IsUnspecified() &&
		!ip.IsLoopback() &&
		!ip.IsMulticast() &&
		!ip.IsLinkLocalUnicast() &&
		!ip.IsLinkLocalMulticast()
}
