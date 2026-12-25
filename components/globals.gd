extends Node

signal played_card(cardColor,cardNb)
enum {OFF, ON_HOLD, ON}
var gameState
var affichagePoints

# Called when the node enters the scene tree for the first time.
func _ready():
	gameState = OFF
	affichagePoints = true
