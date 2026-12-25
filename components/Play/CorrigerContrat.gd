extends TextureButton

var texture
signal clicked(instance)

func _ready():
	texture = load("res://assets/undo.png")
	texture_normal = texture

func _on_CorrigerContrat_mouse_entered():
	modulate = Color.white * 0.9


func _on_CorrigerContrat_mouse_exited():
	modulate = Color.white


func _on_CorrigerContrat_gui_input(event):
	if is_visible():
		if event is InputEventMouseButton:
			if event.pressed:
				modulate = Color.white * 0.7
			else:
					_on_CorrigerContrat_mouse_entered()
					# Le signal est émis au fichier Play (_on_CorrigerContrat_clicked)
					emit_signal("clicked", self)
