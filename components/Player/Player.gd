tool
extends Panel

# REMARK : A BUTTON OBJECT IS A SCENE THAT YOU HAVE TO IMPORT AS A CHILD

signal clicked(instance)

export(String) var text = "Text" setget set_text
export(bool) var filled = false setget set_filled
export(Texture) var texture = null setget set_texture
export(int, "32px", "64px") var size = 0 setget _set_size
export(int, "None", "Left", "Center", "Right") var group = 0 setget set_group

var _unfilled_stylebox = preload("Unfilled.tres")
var _filled_stylebox = preload("Filled.tres")


func _ready():
	$PlayedCard.hide()
	call_deferred("_update_label_size")


func set_group(new_group):
	group = new_group
	if group == 0:
		_unfilled_stylebox = preload("Unfilled.tres")
		_filled_stylebox = preload("Filled.tres")
	elif group == 1:
		_unfilled_stylebox = preload("UnfilledLeft.tres")
		_filled_stylebox = preload("FilledLeft.tres")
	elif group == 2:
		_unfilled_stylebox = preload("UnfilledCenter.tres")
		_filled_stylebox = preload("FilledCenter.tres")
	else:
		_unfilled_stylebox = preload("UnfilledRight.tres")
		_filled_stylebox = preload("FilledRight.tres")
	set_filled(filled)

func _set_size(new_size):
	size = new_size
	var font
	if size == 0:
		font = preload("res://resources/fonts/RobotoLight-32px.tres")
	else:
		font = preload("res://resources/fonts/RobotoLight-64px.tres")
	
	$Label.set("custom_fonts/font", font)
	set_filled(filled)
	call_deferred("_update_label_size")


func _update_label_size():
	$Label.rect_size = rect_size
	$Label.rect_pivot_offset = rect_size / 2.0


func set_text(new_text):
	text = new_text
	$Label.text = text

func set_texture(new_texture):
	texture = new_texture
	if texture:
		$Texture.texture = texture
		$Texture.show()
		$Label.hide()
	else:
		$Texture.hide()
		$Label.show()
	

func set_filled(new_filled):
	filled = new_filled
	if filled:
		$Label.modulate = Color.white
		$Texture.modulate = Color.white
		set("custom_styles/panel", _filled_stylebox)
	else:
		$Label.modulate = Color.black
		$Texture.modulate = Color.black
		set("custom_styles/panel", _unfilled_stylebox)

func _on_Button_resized():
	_update_label_size()

func updatePlayable(playedCards,atout):
	if atout == "Coeur":
		atout = "H"
	elif atout == "Carreau":
		atout = "D"
	elif atout == "Pique":
		atout = "S"
	else:
		atout = "C"
	var highestAtout = 5
	if len(playedCards) != 0:
		for card in playedCards:
			if card[0] == atout:
				if atoutComparison(highestAtout,card[1]):
					highestAtout = card[1]
	var nbAtouts = 0
	var nbCouleurs = -1
	var bourre = false
	if len(playedCards) != 0:
		nbCouleurs = 0
	# On active les atouts et les cartes de la couleur de l'entame
	for i in range(1,10):
		var cardColor = get_node("Hand/Card" + str(i) + "/TextureButton").getColor()
		if cardColor == atout:
			nbAtouts += 1
			get_node("Hand/Card" + str(i) + "/TextureButton").enable()
			if typeof(get_node("Hand/Card" + str(i) + "/TextureButton").getNb()) == typeof("J") and get_node("Hand/Card" + str(i) + "/TextureButton").getNb() == "J":
				bourre = true
		if len(playedCards) != 0:
			if cardColor == playedCards[0][0]:
				nbCouleurs += 1
				get_node("Hand/Card" + str(i)+ "/TextureButton").enable()
	# Si aucune carte de la couleur à joueur, on active tout (sauf les slots correspondant à des cartes déjà jouées)
	for i in range(1,10):
		if get_node("Hand/Card" + str(i) + "/TextureButton").getColor() != "Z":
			if len(playedCards) == 0 or nbCouleurs == 0 or (playedCards[0][0] == atout and nbAtouts == 1 and bourre == true):
				get_node("Hand/Card" + str(i)+ "/TextureButton").enable()
			# Prevent sous-coupe
			if len(playedCards) != 0 and playedCards[0][0] != atout and get_node("Hand/Card" + str(i) + "/TextureButton").getColor() == atout:
				if atoutComparison(highestAtout,get_node("Hand/Card" + str(i) + "/TextureButton").getNb()) == false:
					get_node("Hand/Card" + str(i) + "/TextureButton").disable()
	# Count nb of playable cards
	var count = 0
	for i in range(1,10):
		if get_node("Hand/Card" + str(i)+ "/TextureButton").isPlayable == true:
			count += 1
	# If count == 0, sous-coupe is allowed
	if count == 0:
		for i in range(1,10):
			if len(playedCards) != 0 and playedCards[0][0] != atout and get_node("Hand/Card" + str(i) + "/TextureButton").getColor() == atout:
				if atoutComparison(highestAtout,get_node("Hand/Card" + str(i) + "/TextureButton").getNb()) == false:
					get_node("Hand/Card" + str(i) + "/TextureButton").enable()
	for i in range(1,10):
		get_node("Hand/Card" + str(i)+ "/TextureButton").updateModulate()

	
func disableCards():
	for i in range(1,10):
		get_node("Hand/Card" + str(i) + "/TextureButton").modulate = Color.white
		get_node("Hand/Card" + str(i) + "/TextureButton").disable()


func habilleToInt(a):
	if typeof(a) == typeof("J"):
		if a == "J":
			return 12
		if a == "Q":
			return 13
		if a == "K":
			return 14
		if a == "A":
			return 15
	return a
	
# 6 < 7 < 8 < 10 < Q < K < A < 9 < J
func atoutComparison(a,b):
	a = habilleToInt(a)
	b = habilleToInt(b)
	if b == 12:
		return true
	if b == 9 and a != 12:
		return true
	if a == 12:
		return false
	if a == 9 and b != 12:
		return false
	return (a <= b)


func enableEntame():
	# This modifies only our value and not also the children one
	self_modulate = Color.yellow
	
func disableEntame():
	self_modulate = Color.white
