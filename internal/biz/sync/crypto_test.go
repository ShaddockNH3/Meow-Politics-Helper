package sync

import (
	"testing"
)

// 与 web/src/sync/__tests__/crypto.spec.ts 及 Node crypto 输出严格字节级一致
const (
	fixedVaultID  = "550e8400-e29b-41d4-a716-446655440000"
	fixedKeyB64   = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"
	fixedPlain    = `{"hello":"meow-sync"}`
	fixedAAD      = "vault:550e8400-e29b-41d4-a716-446655440000"
	expectedProof = "h6D-ee2GB9Zma1BIIEemY8A-zQbkjWjoWRUjB4fvmGI"
	expectedEnc   = "AAECAwQFBgcICQoLPCC-fqmJrTm3Y_ru3p5VHvq45BaNIWL5H4kiQqhGHjG1xdwQPA"
	expectedRec   = "MEOW1-VQ6EAOKbQdSnFkRmVUQAAAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f0vs"
)

func TestCryptoInteropVectors(t *testing.T) {
	proof, err := ComputeAuthProof(fixedVaultID, fixedKeyB64)
	if err != nil {
		t.Fatalf("ComputeAuthProof failed: %v", err)
	}
	if proof != expectedProof {
		t.Fatalf("auth proof mismatch: got %s, want %s", proof, expectedProof)
	}

	keyBytes, _ := b64url.DecodeString(fixedKeyB64)
	iv := []byte{0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11}
	enc, err := AESGCMEncrypt(keyBytes, fixedPlain, fixedAAD, iv)
	if err != nil {
		t.Fatalf("AESGCMEncrypt failed: %v", err)
	}
	if enc != expectedEnc {
		t.Fatalf("ciphertext mismatch: got %s, want %s", enc, expectedEnc)
	}

	dec, err := AESGCMDecrypt(keyBytes, expectedEnc, fixedAAD)
	if err != nil || dec != fixedPlain {
		t.Fatalf("AESGCMDecrypt failed: got %q, err=%v", dec, err)
	}

	rec, err := EncodeRecoveryCode(fixedVaultID, fixedKeyB64)
	if err != nil {
		t.Fatalf("EncodeRecoveryCode failed: %v", err)
	}
	if rec != expectedRec {
		t.Fatalf("recovery code mismatch: got %s, want %s", rec, expectedRec)
	}

	vID, vKey, err := DecodeRecoveryCode(rec)
	if err != nil || vID != fixedVaultID || vKey != fixedKeyB64 {
		t.Fatalf("DecodeRecoveryCode failed: id=%s key=%s err=%v", vID, vKey, err)
	}

	if _, _, err := DecodeRecoveryCode(rec[:len(rec)-1] + "A"); err == nil {
		t.Fatal("expected tampered recovery code to fail checksum")
	}
}

func TestECDHHandshake(t *testing.T) {
	host, err := GenerateEphemeralECDH()
	if err != nil {
		t.Fatal(err)
	}
	guest, err := GenerateEphemeralECDH()
	if err != nil {
		t.Fatal(err)
	}
	code := "482916"
	sasA, err := ComputeSASCode(host.PublicB64, guest.PublicB64, code)
	if err != nil {
		t.Fatal(err)
	}
	sasB, err := ComputeSASCode(host.PublicB64, guest.PublicB64, code)
	if err != nil {
		t.Fatal(err)
	}
	if sasA != sasB || len(sasA) != 4 {
		t.Fatalf("SAS mismatch: %s vs %s", sasA, sasB)
	}
	keyA, err := DerivePairKeyBytes(host.Private, guest.PublicB64, code)
	if err != nil {
		t.Fatal(err)
	}
	keyB, err := DerivePairKeyBytes(guest.Private, host.PublicB64, code)
	if err != nil {
		t.Fatal(err)
	}
	vID, _ := GenerateVaultID()
	vKey, _ := GenerateVaultKey()
	sealed, err := SealPairPayload(keyA, code, vID, vKey)
	if err != nil {
		t.Fatal(err)
	}
	outID, outKey, err := UnsealPairPayload(keyB, code, sealed)
	if err != nil || outID != vID || outKey != vKey {
		t.Fatalf("UnsealPairPayload mismatch: %s %s err=%v", outID, outKey, err)
	}
}
