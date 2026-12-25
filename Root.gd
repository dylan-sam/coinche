extends Control

enum {OFF, ON_HOLD, ON}

func _ready():
	$Menu.show()
	$AffichagePoints.hide()
	$Game.hide()
	get_tree().connect("server_disconnected", self, '_reload_game')

func _on_Host_clicked(instance):
	$Menu.hide()
	$AffichagePoints.show()
	

func _on_Join_clicked(instance):
	$Menu.hide()
	$Game.show()
	if Globals.gameState == ON:
		$Game.join("__spectator__")
	else:
		$Game.join($Menu/Username.text)
	
	
func _reload_game():
	$Game.hide()
	$Menu.show()
	get_tree().reload_current_scene()

func _on_Oui_clicked(instance):
	$AffichagePoints.hide()
	Globals.affichagePoints = true
	$Game.show()
	$Game.host($Menu/Username.text)

func _on_Non_clicked(instance):
	$AffichagePoints.hide()
	Globals.affichagePoints = false
	$Game.show()
	$Game.host($Menu/Username.text)


func _on_Spectate_clicked(instance):
	$Menu.hide()
	$Game.show()
	$Game.join("__spectator__")
