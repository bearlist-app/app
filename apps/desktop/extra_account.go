package main

func extensionOperation(op string) bool {
	return op == "member/widgets" || op == "member/status" || op == "member/access" || op == "member/planner" || op == "member/order"
}
