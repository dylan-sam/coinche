extends MenuButton


var popup
var value

# Called when the node enters the scene tree for the first time.
func _ready():
	popup = get_popup()
	for i in ["Carreau", "Pique", "Coeur", "Trèfle"]:
		popup.add_item(i)
	popup.add_item("Passe")
	popup.connect("id_pressed", self, "_on_item_pressed")

func _on_item_pressed(ID):
	value = popup.get_item_text(ID)
	$Label.text = value

func reset():
	value = null
	$Label.text = "Atout"
