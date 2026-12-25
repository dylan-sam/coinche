extends TextEdit

var firstInput
onready var regex = RegEx.new()

func _ready():
	regex.compile("[a-zA-Z0-9]+")
	connect("text_changed", self, "_text_changed")
	connect("focus_entered", self, "reset_text")
	firstInput = true

func reset_text():
	if firstInput == true:
		text = ""
		firstInput = false
		

func _text_changed():
	var final_text = ""

	var regex_match = regex.search_all(text)
	if regex_match:
		for i in range(0,regex_match.size()):
			final_text += regex_match[i].get_string()

	text = final_text.left(10)
	cursor_set_column(text.length())
