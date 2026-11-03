package models

type NetType int

const (
	NetTypeEither NetType = 0
	NetTypeIPv4   NetType = 1
	NetTypeIPv6   NetType = 2
)

type MethodType int

const (
	MethodGET MethodType = iota
	MethodPOST
	MethodPUT
	MethodPATCH
	MethodDELETE
	MethodOPTIONS
	MethodHEAD
)

func (m MethodType) String() string {
	switch m {
	case MethodGET:
		return "GET"
	case MethodPOST:
		return "POST"
	case MethodPUT:
		return "PUT"
	case MethodPATCH:
		return "PATCH"
	case MethodDELETE:
		return "DELETE"
	case MethodOPTIONS:
		return "OPTIONS"
	case MethodHEAD:
		return "HEAD"
	default:
		return "GET"
	}
}
