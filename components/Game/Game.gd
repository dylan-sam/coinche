# https://docs.godotengine.org/fr/stable/tutorials/networking/high_level_multiplayer.html
# https://github.com/godotengine/godot-demo-projects/tree/master/networking/multiplayer_bomber

extends Control

const PORT = 8070


var players
var playersReady
var my_info
var peer
# Game states
enum {OFF, ON_HOLD, ON}
const MAX_PEERS = 10

func _ready():
	$Play.hide()
	players = {}
	playersReady = {}
	my_info = {"name":"Username","seat":0}
	#get_tree().connect("network_peer_connected", self, "_player_connected")
	# When connected_to_server signal is received by client, run _connected_ok
	get_tree().connect("connected_to_server", self, "_connected_ok")
	get_tree().connect("network_peer_disconnected", self, "_player_disconnected")
	#get_tree().connect("server_disconnected", self, "_server_disconnected")

# One player hosts the game. This players has the ID = 1
func host(new_player_name):
	my_info["name"] = new_player_name
	my_info["seat"] = 0
	players[1] = my_info
	peer = NetworkedMultiplayerENet.new()
	peer.create_server(PORT, MAX_PEERS-1)
	get_tree().set_network_peer(peer)
	
func join(new_player_name):
	my_info["name"] = new_player_name
	my_info["seat"] = 0
	peer = NetworkedMultiplayerENet.new()
	peer.create_client("127.0.0.1", PORT)
	get_tree().set_network_peer(peer)

	$Spinner.show()
	# Resume code when get_tree() sends connected_to_server signal
	yield(get_tree(), "connected_to_server")
	$Spinner.hide()

# KNOWN GODOT BUG :
# If peer.set_refuse_new_connections(true), then the server 
# refuses the client connection, but the signal "connected_to_server "
# is sent to the client instead of a "server_disconnected" one.
# The client will time out automatically after a while.

# If we connect to the server, we send our info to the server
# who will transfer it to the other players
func _connected_ok():
	print("Connection : ok")
	players[get_tree().get_network_unique_id()] = my_info
	if not(get_tree().is_network_server()):
		rpc_id(1,"new_player", get_tree().get_network_unique_id(), my_info)


remote func new_player(id, player_info):
	if player_info["name"] != "__spectator__":
		players[id] = player_info.duplicate(true)
	# If we're the server, we send the other players' data to the one who just connected
	# And to the other players, we send the data of the new connected player
	if get_tree().is_network_server():
		rpc_id(id, "updateAffichagePoints", Globals.affichagePoints)
		if player_info["name"] != "__spectator__":
			rpc("new_player",id,player_info)
		for playerId in players:
			if id != playerId:
				rpc_id(id,"register_player",playerId,players[playerId])
		if Globals.gameState == ON and player_info["name"] == "__spectator__":
			$Play.receive_info(my_info,players)
			$Play.sendDataSpectator(id)
			rpc_id(id,"startGame")

remote func updateAffichagePoints(boolean):
	Globals.affichagePoints = boolean
	
remote func register_player(id, player_info):
	players[id] = player_info.duplicate(true)
	if player_info["seat"] != 0:
		update_playerSeat(id,player_info["seat"])
	
remote func startGame():
	Globals.gameState = ON
	hideGame()
	$Play.show()
	if get_tree().is_network_server():
		$Play.resumeGame()

func hideGame():
	$Background.hide()
	for i in range(1,4):
		get_node("Player" + str(i)).hide()

func showGame():
	$Background.show()
	for i in range(1,4):
		get_node("Player" + str(i)).show()
	
# If button Player_i is clicked, seat_i is associated the player who clicked the button
# if the server tells us that the seat is free.
# It is possible to change seat except when the game has already started and is on hold
# because someone disconnected.
func _on_Player1_clicked(instance):
	if my_info["name"] != "__spectator__":
		checkIsFree(1)

func _on_Player2_clicked(instance):
	if my_info["name"] != "__spectator__":
		checkIsFree(2)

func _on_Player3_clicked(instance):
	if my_info["name"] != "__spectator__":
		checkIsFree(3)
		
func _on_Player4_clicked(instance):
	if my_info["name"] != "__spectator__":
		checkIsFree(4)
	

func checkIsFree(seatNb):
	if get_tree().is_network_server():
		var free = true
		for id in players:
			if seatNb == players[id]["seat"]:
				free = false
		if free == true:
			updateSeat(1,seatNb)
	else:
		rpc_id(1,"isFree",seatNb)
	
	
remote func isFree(seatNb):
	if get_tree().is_network_server():
		var free = true
		for id in players:
			if seatNb == players[id]["seat"]:
				free = false
		if free == true:
			updateSeat(get_tree().get_rpc_sender_id(),seatNb)

remote func updateSeat(id,seatNb):
	if get_tree().is_network_server():
		# If the game has started, we cannot change seat.
		if players[id]["seat"] != 0 and players[id]["seat"] != seatNb and Globals.gameState != OFF:
			return
		update_playerSeat(id,seatNb)
		rpc("update_playerSeat",id,seatNb)
					
remote func update_playerSeat(id,seatNb):
	# Check if not already sitting elsewhere to reset its seat is that's the case
	if players[id]["seat"] != 0  and players[id]["seat"] != seatNb and Globals.gameState == OFF :
		get_node("Player" + str(players[id]["seat"]) + "/Label").text = "Player " + str(players[id]["seat"])
	# Then we update its info
	players[id]["seat"] = seatNb
	if id == get_tree().get_network_unique_id():
		my_info["seat"] = seatNb
	# And update its new seat
	if players[id]["seat"] != 0:
		get_node("Player" + str(players[id]["seat"]) + "/Label").text = players[id]["name"]
	# We send to the server that we are ready (i.e. all seats are taken in our client) if that's the case
	var isReady = false
	var takenSeats = []
	for playerId in players:
		if players[playerId]["seat"] != 0:
			takenSeats.append(players[playerId]["seat"])
	if 1 in takenSeats and 2 in takenSeats and 3 in takenSeats and 4 in takenSeats:
		isReady = true
	# If all seats are taken :
	if isReady == true:
		for playerId in players:
			if players[playerId]["seat"] == 0:
				players.erase(playerId)
		# Make us spectator if we are not seated
		if my_info["seat"] == 0:
			my_info["name"] = "__spectator__"
		# Send that we are ready otherwise
		$Play.receive_info(my_info,players)
		if get_tree().is_network_server():
			updatePlayersReady(get_tree().get_network_unique_id())
		else:
			if my_info["name"] != "__spectator__":
				rpc_id(1,"updatePlayersReady",get_tree().get_network_unique_id())
			
func _player_disconnected(id):
	if not(id in players):
		return
	if Globals.gameState == ON:
		Globals.gameState = ON_HOLD
		$Play.hide()
	get_node("Player" + str(players[id]["seat"]) + "/Label").text = "Player " + str(players[id]["seat"])
	players.erase(id)
	showGame()
	
remote func updatePlayersReady(id):
	if get_tree().is_network_server():
		playersReady[id] = true
		if len(playersReady) == 4:
			playersReady = {}
			rpc("startGame")
			startGame()
