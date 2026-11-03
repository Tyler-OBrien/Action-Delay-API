package services

// CSharpRandom implements the same algorithm as C#'s System.Random
// This is the subtractive generator used in .NET Framework and .NET Core/5+
// Algorithm based on: https://github.com/dotnet/runtime/blob/main/src/libraries/System.Private.CoreLib/src/System/Random.Net5CompatImpl.cs
type CSharpRandom struct {
	seedArray [56]int32
	inext     int32
	inextp    int32
}

const (
	mbig  int32 = 0x7FFFFFFF // Int32.MaxValue = 2147483647
	mseed int32 = 161803398
)

// NewCSharpRandom creates a new C#-compatible random number generator with the given seed
func NewCSharpRandom(seed int32) *CSharpRandom {
	r := &CSharpRandom{}

	// Handle int.MinValue specially (like C#)
	var subtraction int32
	if seed == -2147483648 {
		subtraction = mbig
	} else if seed < 0 {
		subtraction = -seed
	} else {
		subtraction = seed
	}

	mj := mseed - subtraction
	r.seedArray[55] = mj
	mk := int32(1)

	var ii int32 = 0
	for i := 1; i < 55; i++ {
		ii += 21
		if ii >= 55 {
			ii -= 55
		}
		r.seedArray[ii] = mk
		mk = mj - mk
		if mk < 0 {
			mk += mbig
		}
		mj = r.seedArray[ii]
	}

	for k := 1; k < 5; k++ {
		for i := int32(1); i < 56; i++ {
			n := i + 30
			if n >= 55 {
				n -= 55
			}
			r.seedArray[i] -= r.seedArray[1+n]
			if r.seedArray[i] < 0 {
				r.seedArray[i] += mbig
			}
		}
	}

	r.inext = 0
	r.inextp = 21
	return r
}

// next returns a random number in [0, mbig)
func (r *CSharpRandom) next() int32 {
	locINext := r.inext
	locINextp := r.inextp

	locINext++
	if locINext >= 56 {
		locINext = 1
	}
	locINextp++
	if locINextp >= 56 {
		locINextp = 1
	}

	retVal := r.seedArray[locINext] - r.seedArray[locINextp]

	if retVal == mbig {
		retVal--
	}
	if retVal < 0 {
		retVal += mbig
	}

	r.seedArray[locINext] = retVal

	r.inext = locINext
	r.inextp = locINextp

	return retVal
}

// NextBytes fills the byte slice with random bytes (matches C# Random.NextBytes)
// In .NET 6+, this uses (byte)Next() which is equivalent to taking low 8 bits
func (r *CSharpRandom) NextBytes(buffer []byte) {
	for i := range buffer {
		buffer[i] = byte(r.next())
	}
}
