extends TextureButton

var isPlayable
var color
var nb

# Called when the node enters the scene tree for the first time.
func _ready():
	color = "Z"
	nb = -1
	texture_normal = load("res://assets/cards/red_back.png")
	isPlayable = false
	modulate = Color.white


func _on_TextureButton_mouse_entered():
	if isPlayable:
		modulate = Color.yellow


func _on_TextureButton_mouse_exited():
	if isPlayable:
		updateModulate()

# nb from 6 to 10, J, Q, K, A and color from C,D,H,S
func set_texture(new_color, new_nb):
	color = new_color
	nb = new_nb
	texture_normal = load("res://assets/cards/" + str(nb) + str(color) + ".png")

func disable():
	isPlayable = false

func enable():
	isPlayable = true

func updateModulate():
	if not(isPlayable):
		modulate = Color.gray
	else:
		modulate = Color.white

func getColor():
	if is_visible():
		return color
	else:
		return "Z"
	
func getNb():
	if is_visible():
		return nb
	else:
		return -1
	
func _on_TextureButton_button_down():
	if isPlayable:
		Globals.emit_signal("played_card",color,nb)
