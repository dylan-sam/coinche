extends MenuButton


var popup
var value

# Called when the node enters the scene tree for the first time.
func _ready():
	popup = get_popup()
	for i in range(60,160,10):
		popup.add_item(str(i))
	popup.add_item("Match")
	popup.add_item("Générale")
	popup.add_item("Passe")
	popup.connect("id_pressed", self, "_on_item_pressed")

func _on_item_pressed(ID):
	value = popup.get_item_text(ID)
	$Label.text = value

func reset():
	value = null
	$Label.text = "Points"
