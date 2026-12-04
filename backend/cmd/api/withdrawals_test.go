package main

import (
	"strings"
	"testing"
)

func TestNormalizeAccountNumber(t *testing.T) {
	if got := normalizeAccountNumber("0801-234 5678"); got != "08012345678" {
		t.Fatalf("normalizeAccountNumber() = %q", got)
	}
	if got := normalizeAccountNumber("abc"); got != "" {
		t.Fatalf("normalizeAccountNumber(non-digits) = %q", got)
	}
}

func TestAccountNumberHash(t *testing.T) {
	first := accountNumberHash("08012345678")
	second := accountNumberHash("08012345678")
	third := accountNumberHash("08012345679")
	if first != second {
		t.Fatal("hash is not deterministic")
	}
	if first == third {
		t.Fatal("different account numbers produced the same hash")
	}
	if len(first) != 64 || strings.ContainsAny(first, "- ") {
		t.Fatalf("unexpected hash format %q", first)
	}
}

func TestValidBankCode(t *testing.T) {
	for _, code := range []string{"058", "044", "GTBANKPLC"} {
		if !validBankCode(code) {
			t.Fatalf("validBankCode(%q) = false", code)
		}
	}
	for _, code := range []string{"", "ab", "12-3", "TOO_LONG_CODE"} {
		if validBankCode(code) {
			t.Fatalf("validBankCode(%q) = true", code)
		}
	}
}

func TestValidWithdrawalAmount(t *testing.T) {
	if validWithdrawalAmount(withdrawalMinNaira-1) || validWithdrawalAmount(withdrawalMaxNaira+1) {
		t.Fatal("amount boundaries are not enforced")
	}
	if !validWithdrawalAmount(1_000) || !validWithdrawalAmount(5_000_000) {
		t.Fatal("valid boundary amounts were rejected")
	}
}

func TestWithdrawalReference(t *testing.T) {
	id := "2f8c9a10-6d47-4b15-9a01-5d3a7c8e2b11"
	reference := withdrawalReference(id)
	if !strings.HasPrefix(reference, "WD-") || strings.Count(reference, "-") != 1 {
		t.Fatalf("unexpected reference %q", reference)
	}
	if strings.ToUpper(reference) != reference || len(reference) != 35 {
		t.Fatalf("reference is not stable uppercase hex: %q", reference)
	}
}

func TestWithdrawalIdempotencyKeyIsScopedToUser(t *testing.T) {
	first := withdrawalIdempotencyKey("user-1", "same-key")
	second := withdrawalIdempotencyKey("user-2", "same-key")
	if first == second || !strings.Contains(first, "user-1") {
		t.Fatalf("idempotency keys are not user-scoped: %q %q", first, second)
	}
}

func TestNormalizeTransferStatus(t *testing.T) {
	cases := map[string]string{
		"success":    "SUCCESS",
		"successful": "SUCCESS",
		"failed":     "FAILED",
		"reversed":   "REVERSED",
		"pending":    "PENDING",
		"":           "",
	}
	for input, expected := range cases {
		if got := normalizeTransferStatus(input); got != expected {
			t.Fatalf("normalizeTransferStatus(%q) = %q, want %q", input, got, expected)
		}
	}
}

func TestPaystackBaseURL(t *testing.T) {
	t.Setenv("PAYSTACK_API_BASE_URL", "")
	if got := paystackBaseURL(); got != "https://api.paystack.co" {
		t.Fatalf("default Paystack base URL = %q", got)
	}
	t.Setenv("PAYSTACK_API_BASE_URL", "http://localhost:9999/")
	if got := paystackBaseURL(); got != "http://localhost:9999" {
		t.Fatalf("configured Paystack base URL = %q", got)
	}
}
