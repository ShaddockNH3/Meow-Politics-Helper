package sync

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	stdsync "sync"
	"testing"

	"quiz/internal/biz/model"
	"quiz/internal/biz/repo"
)

// 内存模拟 Cloudflare Worker，用于 Go 双端配对 + 双向同步 + 墓碑防复活端到端测试
type mockCFServer struct {
	mu          stdsync.Mutex
	proofHashes map[string]string
	tokens      map[string]string
	ops         []struct {
		Seq        int64  `json:"seq"`
		OpID       string `json:"op_id"`
		DeviceID   string `json:"device_id"`
		Ciphertext string `json:"ciphertext"`
	}
	snapshot *struct {
		BaseSeq    int64  `json:"base_seq"`
		Ciphertext string `json:"ciphertext"`
		CreatedAt  int64  `json:"created_at"`
	}
	pairCode      string
	pairHostPub   string
	pairHostSec   string
	pairGuestPub  string
	pairGuestSec  string
	pairSealed    string
	pairStatus    string
	pairVaultID   string
	pairGuestDev  string
	pairGuestName string
	pairGuestTok  string
}

func newMockCFServer() *httptest.Server {
	s := &mockCFServer{
		proofHashes: make(map[string]string),
		tokens:      make(map[string]string),
	}
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		s.mu.Lock()
		defer s.mu.Unlock()
		switch r.URL.Path {
		case "/api/sync/health":
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true})
		case "/api/sync/vault/create":
			var req struct {
				VaultID   string `json:"vault_id"`
				AuthProof string `json:"auth_proof"`
				DeviceID  string `json:"device_id"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			s.proofHashes[req.VaultID] = req.AuthProof
			tok := "tok-host-" + req.DeviceID
			s.tokens[tok] = req.DeviceID
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok": true, "vault_id": req.VaultID, "device_id": req.DeviceID, "device_token": tok, "latest_seq": 0,
			})
		case "/api/sync/vault/recover":
			var req struct {
				VaultID   string `json:"vault_id"`
				AuthProof string `json:"auth_proof"`
				DeviceID  string `json:"device_id"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			if s.proofHashes[req.VaultID] != req.AuthProof {
				w.WriteHeader(403)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": "恢复码校验失败"})
				return
			}
			tok := "tok-rec-" + req.DeviceID
			s.tokens[tok] = req.DeviceID
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok": true, "vault_id": req.VaultID, "device_id": req.DeviceID, "device_token": tok, "latest_seq": len(s.ops),
			})
		case "/api/sync/pair/create":
			var req struct {
				VaultID string `json:"vault_id"`
				EphPubA string `json:"eph_pub_a"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			s.pairCode = "123456"
			s.pairVaultID = req.VaultID
			s.pairHostPub = req.EphPubA
			s.pairHostSec = "hsec"
			s.pairStatus = "waiting"
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": s.pairCode, "host_secret": s.pairHostSec, "expires_at": 9999999999999,
			})
		case "/api/sync/pair/claim":
			var req struct {
				Code        string `json:"code"`
				GuestDevID  string `json:"guest_device_id"`
				GuestName   string `json:"guest_device_name"`
				EphPubB     string `json:"eph_pub_b"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			s.pairGuestPub = req.EphPubB
			s.pairGuestDev = req.GuestDevID
			s.pairGuestName = req.GuestName
			s.pairGuestSec = "gsec"
			s.pairStatus = "claimed"
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok": true, "eph_pub_a": s.pairHostPub, "host_device_name": "Host", "host_platform": "local",
				"guest_secret": s.pairGuestSec, "expires_at": 9999999999999,
			})
		case "/api/sync/pair/status":
			role := r.URL.Query().Get("role")
			if role == "host" {
				_ = json.NewEncoder(w).Encode(map[string]any{
					"status": s.pairStatus, "eph_pub_b": s.pairGuestPub,
					"guest_device_id": s.pairGuestDev, "guest_device_name": s.pairGuestName,
				})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status": s.pairStatus, "eph_pub_a": s.pairHostPub, "vault_id": s.pairVaultID,
				"sealed_payload": s.pairSealed, "guest_token": s.pairGuestTok,
			})
		case "/api/sync/pair/approve":
			var req struct {
				SealedPayload string `json:"sealed_payload"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			s.pairSealed = req.SealedPayload
			s.pairGuestTok = "tok-guest-" + s.pairGuestDev
			s.tokens[s.pairGuestTok] = s.pairGuestDev
			s.pairStatus = "approved"
			_ = json.NewEncoder(w).Encode(map[string]bool{"ok": true})
		case "/api/sync/push":
			tok := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
			devID := s.tokens[tok]
			var req struct {
				Ops []struct {
					OpID       string `json:"op_id"`
					Ciphertext string `json:"ciphertext"`
				} `json:"ops"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			acc := 0
			for _, op := range req.Ops {
				s.ops = append(s.ops, struct {
					Seq        int64  `json:"seq"`
					OpID       string `json:"op_id"`
					DeviceID   string `json:"device_id"`
					Ciphertext string `json:"ciphertext"`
				}{
					Seq: int64(len(s.ops) + 1), OpID: op.OpID, DeviceID: devID, Ciphertext: op.Ciphertext,
				})
				acc++
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "latest_seq": len(s.ops), "accepted": acc, "duplicates": 0})
		case "/api/sync/pull":
			var since int64
			if raw := r.URL.Query().Get("since"); raw != "" {
				for _, ch := range raw {
					if ch >= '0' && ch <= '9' {
						since = since*10 + int64(ch-'0')
					}
				}
			}
			var out []any
			for _, op := range s.ops {
				if op.Seq > since {
					out = append(out, op)
				}
			}
			if out == nil {
				out = []any{}
			}
			var snap any
			if since == 0 && s.snapshot != nil {
				snap = s.snapshot
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"ok": true, "latest_seq": len(s.ops), "snapshot": snap, "ops": out, "has_more": false,
			})
		case "/api/sync/snapshot":
			var req struct {
				BaseSeq    int64  `json:"base_seq"`
				Ciphertext string `json:"ciphertext"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			s.snapshot = &struct {
				BaseSeq    int64  `json:"base_seq"`
				Ciphertext string `json:"ciphertext"`
				CreatedAt  int64  `json:"created_at"`
			}{BaseSeq: req.BaseSeq, Ciphertext: req.Ciphertext}
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "base_seq": req.BaseSeq})
		case "/api/sync/devices":
			_ = json.NewEncoder(w).Encode(map[string]any{"devices": []DeviceInfo{}})
		default:
			w.WriteHeader(404)
		}
	}))
}

func TestManagerPairAndBidirectionalSync(t *testing.T) {
	srv := newMockCFServer()
	defer srv.Close()
	ctx := context.Background()

	storeA := repo.NewFileStore(t.TempDir())
	banksA := repo.NewBankRepo(storeA)
	recA := repo.NewRecordRepo(storeA)
	mgrA := NewManager(storeA, banksA, recA, srv.URL)

	storeB := repo.NewFileStore(t.TempDir())
	banksB := repo.NewBankRepo(storeB)
	recB := repo.NewRecordRepo(storeB)
	mgrB := NewManager(storeB, banksB, recB, srv.URL)

	if _, err := mgrA.CreateVault(ctx, "alice", srv.URL, "Mac A"); err != nil {
		t.Fatalf("CreateVault failed: %v", err)
	}

	// 1. 6 位码配对握手
	hostPair, err := mgrA.PairCreate(ctx, "alice")
	if err != nil {
		t.Fatalf("PairCreate failed: %v", err)
	}
	guestPair, err := mgrB.PairClaim(ctx, "bob", hostPair.Code, srv.URL, "PC B")
	if err != nil {
		t.Fatalf("PairClaim failed: %v", err)
	}
	polledHost, err := mgrA.PairStatus(ctx, "alice", "host", hostPair.Code, hostPair.HostSecret)
	if err != nil {
		t.Fatal(err)
	}
	hp := polledHost.(*PairHostState)
	if hp.SasCode != guestPair.SasCode {
		t.Fatalf("SAS mismatch: host=%s guest=%s", hp.SasCode, guestPair.SasCode)
	}
	if err := mgrA.PairApprove(ctx, "alice", hostPair.Code, hostPair.HostSecret); err != nil {
		t.Fatalf("PairApprove failed: %v", err)
	}
	polledGuest, err := mgrB.PairStatus(ctx, "bob", "guest", guestPair.Code, guestPair.GuestSecret)
	if err != nil {
		t.Fatal(err)
	}
	if polledGuest.(*PairGuestState).Status != "approved" {
		t.Fatalf("expected guest approved")
	}

	// 2. A 答错一道题并推送 -> B 同步拉取后错题本应存在
	q := model.Question{
		QuestionNumber:     "1",
		QuestionType:       "单选题",
		QuestionText:       "同步测试题目",
		Options:            map[string]string{"A": "甲", "B": "乙"},
		CorrectAnswer:      "A",
		OriginalChapterKey: "0",
	}
	_ = recA.RecordAnswer("alice", "maogai", q, "B", false)
	mgrA.OnAnswerRecorded("alice", "maogai", q, "B", false)
	if _, err := mgrA.SyncNow(ctx, "alice"); err != nil {
		t.Fatal(err)
	}
	if _, err := mgrB.SyncNow(ctx, "bob"); err != nil {
		t.Fatal(err)
	}
	bookB, err := recB.ListIncorrect("bob", "maogai")
	if err != nil || len(bookB) != 1 || bookB[0].QuestionText != "同步测试题目" {
		t.Fatalf("expected B to receive incorrect item, got %+v err=%v", bookB, err)
	}

	// 3. B 删除错题并推送 -> A 同步拉取后错题本应被清空（墓碑生效）
	_, _ = recB.DeleteIncorrect("bob", "maogai", "0", "1")
	mgrB.OnIncorrectDeleted("bob", "maogai", "0", "1")
	_, _ = mgrB.SyncNow(ctx, "bob")
	_, _ = mgrA.SyncNow(ctx, "alice")
	bookA, _ := recA.ListIncorrect("alice", "maogai")
	if len(bookA) != 0 {
		t.Fatalf("expected A incorrect deleted via tombstone, got %+v", bookA)
	}

	// 4. 验证恢复码
	recCode, err := mgrA.GetRecoveryCode("alice")
	if err != nil || !strings.HasPrefix(recCode, "MEOW1-") {
		t.Fatalf("bad recovery code: %s err=%v", recCode, err)
	}
	storeC := repo.NewFileStore(t.TempDir())
	mgrC := NewManager(storeC, repo.NewBankRepo(storeC), repo.NewRecordRepo(storeC), srv.URL)
	if _, err := mgrC.RecoverWithCode(ctx, "charlie", recCode, srv.URL, "Laptop C"); err != nil {
		t.Fatalf("RecoverWithCode failed: %v", err)
	}
}
