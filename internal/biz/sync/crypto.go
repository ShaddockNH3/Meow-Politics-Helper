// Package sync 提供与前端 web/src/sync/crypto.ts 严格字节级互通的端到端加密与跨设备同步引擎。
package sync

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"
)

// RawURLEncoding 是无 padding 的 Base64URL 编码，与浏览器端保持完全一致。
var b64url = base64.RawURLEncoding

// GenerateVaultID 生成随机 UUIDv4 字符串。
func GenerateVaultID() (string, error) {
	var b [16]byte
	if _, err := io.ReadFull(rand.Reader, b[:]); err != nil {
		return "", err
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x",
		b[0:4], b[4:6], b[6:8], b[8:10], b[10:16]), nil
}

// GenerateVaultKey 生成 32 字节随机 AES-256 密钥（Base64URL）。
func GenerateVaultKey() (string, error) {
	b := make([]byte, 32)
	if _, err := io.ReadFull(rand.Reader, b); err != nil {
		return "", err
	}
	return b64url.EncodeToString(b), nil
}

// GenerateOpID 生成单调可读的随机操作 ID。
func GenerateOpID() string {
	ts := strconv.FormatInt(time.Now().UnixMilli(), 36)
	for len(ts) < 9 {
		ts = "0" + ts
	}
	r := make([]byte, 9)
	_, _ = io.ReadFull(rand.Reader, r)
	return ts + "-" + b64url.EncodeToString(r)
}

func uuidToBytes(id string) ([]byte, error) {
	clean := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(id), "-", ""))
	if len(clean) != 32 {
		return nil, errors.New("无效的同步空间 ID")
	}
	return hex.DecodeString(clean)
}

func bytesToUUID(b []byte) (string, error) {
	if len(b) != 16 {
		return "", errors.New("无效的 UUID 字节长度")
	}
	h := hex.EncodeToString(b)
	return fmt.Sprintf("%s-%s-%s-%s-%s", h[0:8], h[8:12], h[12:16], h[16:20], h[20:32]), nil
}

// EphemeralKeyPair 封装临时 P-256 ECDH 密钥对。
type EphemeralKeyPair struct {
	Private    *ecdh.PrivateKey
	PublicRaw  []byte
	PublicB64  string
}

// GenerateEphemeralECDH 生成临时 P-256 ECDH 密钥对。
func GenerateEphemeralECDH() (*EphemeralKeyPair, error) {
	priv, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	raw := priv.PublicKey().Bytes()
	return &EphemeralKeyPair{
		Private:   priv,
		PublicRaw: raw,
		PublicB64: b64url.EncodeToString(raw),
	}, nil
}

// DerivePairKeyBytes 通过 P-256 ECDH + HKDF-SHA256 派生配对临时密钥。
func DerivePairKeyBytes(priv *ecdh.PrivateKey, peerPubB64, pairCode string) ([]byte, error) {
	peerRaw, err := b64url.DecodeString(strings.TrimSpace(peerPubB64))
	if err != nil {
		return nil, fmt.Errorf("解析对端公钥失败: %w", err)
	}
	peerPub, err := ecdh.P256().NewPublicKey(peerRaw)
	if err != nil {
		return nil, fmt.Errorf("导入对端公钥失败: %w", err)
	}
	shared, err := priv.ECDH(peerPub)
	if err != nil {
		return nil, fmt.Errorf("ECDH 协商失败: %w", err)
	}
	salt := "meow-pair:" + pairCode
	info := "meow-pair-v1"
	return hkdf.Key(sha256.New, shared, []byte(salt), info, 32)
}

// ComputeSASCode 计算 4 位核验短码（顺序固定为 A || B || code）。
func ComputeSASCode(ephPubAB64, ephPubBB64, pairCode string) (string, error) {
	pubA, err := b64url.DecodeString(strings.TrimSpace(ephPubAB64))
	if err != nil {
		return "", err
	}
	pubB, err := b64url.DecodeString(strings.TrimSpace(ephPubBB64))
	if err != nil {
		return "", err
	}
	h := sha256.New()
	h.Write(pubA)
	h.Write(pubB)
	h.Write([]byte(pairCode))
	sum := h.Sum(nil)
	val := binary.BigEndian.Uint16(sum[:2]) % 10000
	return fmt.Sprintf("%04d", val), nil
}

// AESGCMEncrypt 使用 AES-256-GCM 加密，输出 Base64URL(iv(12) || ciphertext+tag)。
func AESGCMEncrypt(keyBytes []byte, plaintext, aad string, fixedIV []byte) (string, error) {
	block, err := aes.NewCipher(keyBytes)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	var iv []byte
	if len(fixedIV) == 12 {
		iv = fixedIV
	} else {
		iv = make([]byte, 12)
		if _, err := io.ReadFull(rand.Reader, iv); err != nil {
			return "", err
		}
	}
	sealed := gcm.Seal(nil, iv, []byte(plaintext), []byte(aad))
	packed := make([]byte, 0, len(iv)+len(sealed))
	packed = append(packed, iv...)
	packed = append(packed, sealed...)
	return b64url.EncodeToString(packed), nil
}

// AESGCMDecrypt 解密 AES-256-GCM 密文。
func AESGCMDecrypt(keyBytes []byte, packedB64, aad string) (string, error) {
	packed, err := b64url.DecodeString(strings.TrimSpace(packedB64))
	if err != nil {
		return "", err
	}
	if len(packed) < 12+16 {
		return "", errors.New("密文数据损坏或长度不足")
	}
	block, err := aes.NewCipher(keyBytes)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	plain, err := gcm.Open(nil, packed[:12], packed[12:], []byte(aad))
	if err != nil {
		return "", errors.New("密文解密失败，密钥或数据不匹配")
	}
	return string(plain), nil
}

// ComputeAuthProof 计算零知识身份校验凭证 HMAC-SHA256(vault_key, "meow-vault-auth-v1:" + vault_id)。
func ComputeAuthProof(vaultID, vaultKeyB64 string) (string, error) {
	keyBytes, err := b64url.DecodeString(strings.TrimSpace(vaultKeyB64))
	if err != nil {
		return "", err
	}
	mac := hmac.New(sha256.New, keyBytes)
	mac.Write([]byte("meow-vault-auth-v1:" + vaultID))
	return b64url.EncodeToString(mac.Sum(nil)), nil
}

// EncodeRecoveryCode 生成带 16-bit 校验和的 MEOW1- 恢复码。
func EncodeRecoveryCode(vaultID, vaultKeyB64 string) (string, error) {
	uuidBytes, err := uuidToBytes(vaultID)
	if err != nil {
		return "", err
	}
	keyBytes, err := b64url.DecodeString(strings.TrimSpace(vaultKeyB64))
	if err != nil || len(keyBytes) != 32 {
		return "", errors.New("同步密钥长度无效")
	}
	body := make([]byte, 0, 48)
	body = append(body, uuidBytes...)
	body = append(body, keyBytes...)
	sum := sha256.Sum256(body)
	packed := make([]byte, 0, 50)
	packed = append(packed, body...)
	packed = append(packed, sum[0], sum[1])
	return "MEOW1-" + b64url.EncodeToString(packed), nil
}

// DecodeRecoveryCode 解析并校验 MEOW1- 恢复码。
func DecodeRecoveryCode(code string) (vaultID, vaultKeyB64 string, err error) {
	trimmed := strings.ReplaceAll(strings.TrimSpace(code), " ", "")
	trimmed = strings.ReplaceAll(trimmed, "\n", "")
	trimmed = strings.ReplaceAll(trimmed, "\t", "")
	if !strings.HasPrefix(trimmed, "MEOW1-") {
		return "", "", errors.New("恢复码格式不正确（应以 MEOW1- 开头）")
	}
	packed, err := b64url.DecodeString(trimmed[6:])
	if err != nil {
		return "", "", errors.New("恢复码包含无效字符")
	}
	if len(packed) != 50 {
		return "", "", errors.New("恢复码长度不正确")
	}
	body := packed[:48]
	sum := sha256.Sum256(body)
	if packed[48] != sum[0] || packed[49] != sum[1] {
		return "", "", errors.New("恢复码校验失败，请检查是否抄写完整")
	}
	id, err := bytesToUUID(body[:16])
	if err != nil {
		return "", "", err
	}
	return id, b64url.EncodeToString(body[16:48]), nil
}

// SealPairPayload 密封移交 vault_id 与 vault_key。
func SealPairPayload(pairKey []byte, pairCode, vaultID, vaultKeyB64 string) (string, error) {
	raw, err := json.Marshal(map[string]string{
		"vault_id":  vaultID,
		"vault_key": vaultKeyB64,
	})
	if err != nil {
		return "", err
	}
	return AESGCMEncrypt(pairKey, string(raw), "pair:"+pairCode, nil)
}

// UnsealPairPayload 解密对端发来的 vault_id 与 vault_key。
func UnsealPairPayload(pairKey []byte, pairCode, sealedB64 string) (vaultID, vaultKeyB64 string, err error) {
	plain, err := AESGCMDecrypt(pairKey, sealedB64, "pair:"+pairCode)
	if err != nil {
		return "", "", err
	}
	var payload struct {
		VaultID  string `json:"vault_id"`
		VaultKey string `json:"vault_key"`
	}
	if err := json.Unmarshal([]byte(plain), &payload); err != nil {
		return "", "", err
	}
	return payload.VaultID, payload.VaultKey, nil
}

// EncryptVaultData 加密写入 Vault 的 Op 或 Snapshot。
func EncryptVaultData(vaultID, vaultKeyB64 string, payload any) (string, error) {
	keyBytes, err := b64url.DecodeString(strings.TrimSpace(vaultKeyB64))
	if err != nil {
		return "", err
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	return AESGCMEncrypt(keyBytes, string(raw), "vault:"+vaultID, nil)
}

// DecryptVaultData 解密来自 Vault 的密文 JSON。
func DecryptVaultData(vaultID, vaultKeyB64, ciphertextB64 string, target any) error {
	keyBytes, err := b64url.DecodeString(strings.TrimSpace(vaultKeyB64))
	if err != nil {
		return err
	}
	plain, err := AESGCMDecrypt(keyBytes, ciphertextB64, "vault:"+vaultID)
	if err != nil {
		return err
	}
	return json.Unmarshal([]byte(plain), target)
}
