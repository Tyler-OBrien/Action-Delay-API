package services

import (
	"testing"
)

func TestCSharpRandom_MatchesDotNet(t *testing.T) {
	// Test vectors verified from C# System.Random (.NET 8/9/10)
	tests := []struct {
		seed     int32
		expected []byte
	}{
		{12345, []byte{223, 158, 2, 245, 173, 242, 71, 60, 20, 87}},
		{42, []byte{62, 23, 186, 150, 174, 4, 205, 59, 153, 134}},
		{0, []byte{26, 12, 70, 111, 93, 117, 228, 216, 173, 103}},
	}

	for _, tc := range tests {
		rng := NewCSharpRandom(tc.seed)
		buf := make([]byte, 10)
		rng.NextBytes(buf)

		for i, b := range buf {
			if b != tc.expected[i] {
				t.Errorf("seed %d, byte %d: got %d, want %d", tc.seed, i, b, tc.expected[i])
			}
		}
	}
}

func TestCSharpRandom_DifferentSeeds(t *testing.T) {
	rng1 := NewCSharpRandom(100)
	rng2 := NewCSharpRandom(200)

	buf1 := make([]byte, 10)
	buf2 := make([]byte, 10)
	rng1.NextBytes(buf1)
	rng2.NextBytes(buf2)

	same := true
	for i := range buf1 {
		if buf1[i] != buf2[i] {
			same = false
			break
		}
	}
	if same {
		t.Error("different seeds should produce different sequences")
	}
}

func TestCSharpRandom_SameSeedSameOutput(t *testing.T) {
	rng1 := NewCSharpRandom(42)
	rng2 := NewCSharpRandom(42)

	buf1 := make([]byte, 100)
	buf2 := make([]byte, 100)
	rng1.NextBytes(buf1)
	rng2.NextBytes(buf2)

	for i := range buf1 {
		if buf1[i] != buf2[i] {
			t.Errorf("same seed should produce same sequence, differ at byte %d", i)
			break
		}
	}
}
