extends Node2D

var players
var my_info
var my_cards
# Game states
enum {OFF, ON_HOLD, ON}
var scores
var scoreDonne
var values = [6,7,8,9,10,"J","Q","K","A"]
var colors = ["C","D","H","S"]
var cardLst
# Variable mémorisant qui a eu l'entame au début du contrat
var entame
var gameStarted 
# Variable mémorisant le nombre de pli du contrat actuel
var pli
# Variable mémorisant à quel joueur c'est le tour de jouer
var token 
# Cartes jouées dans la pli actuelle
var playedCards
var previousPli
var previousToken
var currentContrat
var previousContrat
var echecContrat
# Gagnant de la pli précédente
var previousWinner
var aFaitMatch 
var aFaitGenerale
var receivedPlayedCards
var receivedEndPli
var receivedResetReady
var receivedUpdateContrat
var relativePlayers
var partieFinie
var partieWinner
var playedCardsDonne
var _4xPasse
var gameEnded
# Variable -1, 0, 1 utilisée par le serveur pour savoir si on est dans une phase
# d'envoi de la carte jouée aux joueurs.
# -1 = Pas dans une phase d'envoi
# 0 = phase d'envoi, mais carte pas encore reçue
# 1 = phase d'envoi et carte reçue
var updatingPlayedCards
# Copie de playedCardsDonne et playedCards avant de recevoir une nouvelle 
# carte. Utile en cas de déconnexion pendant cette phase.
var copyPlayedCardsDonne
var copyPlayedCards
# default seed : -6398989897141750821

# Called when the node enters the scene tree for the first time.
func _ready():
	cacherMises()
	players = {}
	my_info = {"name":"Username","seat":0}
	relativePlayers = {}
	# Server variables for control
	receivedPlayedCards = {}
	receivedEndPli = {}
	receivedResetReady = {}
	receivedUpdateContrat = {}
	# Ordered list of played cards in current pli
	playedCards = []
	previousToken = 0
	previousPli = []
	# in current donne (only used by server for recovery in case of disconnection)
	playedCardsDonne = []
	my_cards = []
	currentContrat = []
	previousContrat = []
	scores = {"Nous":0,"Eux":0}
	scoreDonne = {"Nous":0,"Eux":0}
	updatingPlayedCards = -1
	copyPlayedCardsDonne = []
	copyPlayedCards = []
	randomize()
	seed(randi())
	entame = 1
	token = entame
	pli = 0
	previousWinner = 0
	aFaitMatch = {"Nous":true,"Eux":true}
	aFaitGenerale = {1:true,2:true,3:true,4:true}
	gameStarted = false
	cardLst = []
	echecContrat = false
	partieFinie = false
	gameEnded = false
	_4xPasse = false
	$CorrigerContrat.hide()
	Globals.connect("played_card",self,"sendPlayedCard")
	for y in colors:
		for x in values:
			cardLst.append([y,x])


func receive_info(myInfo,playersInfo):
	my_info = myInfo
	if my_info["seat"] == 0:
		my_info["name"] = "__spectator__"
	players = playersInfo
	if pli == 0 and len(playedCards) == 0:
		if Globals.affichagePoints == true:
			$DonneRect/Donne.bbcode_text = """Contrat Actuel[table=3]
			[cell]| [/cell]
			[cell]| Nous : 0 [/cell]
			[cell]| Eux : 0 [/cell]
			[/table]"""
		else:
			$DonneRect/Donne.bbcode_text = """Contrat Actuel[table=3]
			[cell]| [/cell]
			[cell]| Nous : / [/cell]
			[cell]| Eux : / [/cell]
			[/table]"""
	if my_info["name"] == "__spectator__":
		for i in range(1,10):
			get_node("You/Hand/Card" + str(i) + "/TextureButton").hide()
	updateSeats()

func updateSeats():
	var my_id = get_tree().get_network_unique_id()
	var my_seat = my_info["seat"]
	relativePlayers["You"] = {"name":my_info["name"], "id":my_id, "seat":my_info["seat"]}
	if my_info["name"] == "__spectator__":
		relativePlayers["You"] = {"name":players[1]["name"], "id":1, "seat":players[1]["seat"]}
		my_id = 1
		my_seat = players[1]["seat"]
	$You/Label.text = relativePlayers["You"]["name"]
	for playerId in players:
		if my_id != playerId:
			if players[playerId]["seat"]-1 == posmod(my_seat-1+1,4):
				relativePlayers["Right"] = {"name":players[playerId]["name"], "id":playerId, "seat":players[playerId]["seat"]}
				$Right/Label.text = relativePlayers["Right"]["name"]
			elif players[playerId]["seat"]-1 == posmod(my_seat-1-1,4):
				relativePlayers["Left"] = {"name":players[playerId]["name"], "id":playerId, "seat":players[playerId]["seat"]}
				$Left/Label.text = relativePlayers["Left"]["name"]
			else:
				relativePlayers["Top"] = {"name":players[playerId]["name"], "id":playerId, "seat":players[playerId]["seat"]}
				$Top/Label.text = relativePlayers["Top"]["name"]
	$Valider.updateRelativePlayers(relativePlayers)
	# This is done to avoid that the entame changes if someone disconnects then reconnects
	# gameStarted becomes true for all players when they receive cards (below)
	# For the player reconnecting, he will compute this entame, but it will be modified by the server
	# in resetData() below.
	if gameStarted == false:
		entame = 0
		for playerId in players:
			entame = (entame + (playerId%4)*players[playerId]["seat"] + len(players[playerId]["name"])%4 + hash(players[playerId]["name"])%4)
		entame = entame%4+1
		token = entame
		updateCurPlayerColor()
		
func resumeGame():
	if get_tree().is_network_server():
		if gameStarted == false:
			gameStarted = true
			initDonne()
		else:
			resendCards()
			resendData()

func sendDataSpectator(id):
	if get_tree().is_network_server():
		rpc_id(id,"resetData",pli,entame,previousWinner,previousPli,previousToken,token,scores,scoreDonne,echecContrat,partieFinie,gameEnded,aFaitMatch,aFaitGenerale,currentContrat,previousContrat,playedCards,$HistoriqueRect/Historique.bbcode_text, $LastDonneRect/LastDonne.bbcode_text, $DonneRect/Donne.bbcode_text)

################ Resending/Resetting data in case of disconnection #####################
func resendData():
	if get_tree().is_network_server():
		# Recompute token
		var tokenStart = entame
		if previousWinner != 0:
			tokenStart = previousWinner
		token = tokenStart + len(playedCards)
		if token > 4:
			token -= 4
		# Voir fonction updateResetReady ligne 316
		# updatingPlayedCards = 0 signifie qu'on est dans une phase
		# d'envoi de cartes, mais qu'on a pas reçu la carte.
		# Pour éviter des soucis de données, on récupère notre backup des cartes.
		if updatingPlayedCards == 0:
			playedCardsDonne = copyPlayedCardsDonne.duplicate(true)
			playedCards = copyPlayedCards.duplicate(true)
		rpc("resetData",pli,entame,previousWinner,previousPli,previousToken,token,scores,scoreDonne,echecContrat,partieFinie,gameEnded,aFaitMatch,aFaitGenerale,currentContrat,previousContrat,playedCards,$HistoriqueRect/Historique.bbcode_text, $LastDonneRect/LastDonne.bbcode_text, $DonneRect/Donne.bbcode_text)
		resetData(pli,entame,previousWinner,previousPli,previousToken,token,scores,scoreDonne,echecContrat,partieFinie,gameEnded,aFaitMatch,aFaitGenerale,currentContrat,previousContrat,playedCards,$HistoriqueRect/Historique.bbcode_text, $LastDonneRect/LastDonne.bbcode_text, $DonneRect/Donne.bbcode_text)
		
remote func resetData(new_pli,new_entame,new_previousWinner,new_previousPli,new_previousToken,new_token,new_scores,new_scoreDonne,new_echecContrat,
new_partieFinie,new_gameEnded,new_aFaitMatch,new_aFaitGenerale,new_currentContrat,new_previousContrat,new_playedCards,
new_historiqueText, new_lastDonneText, new_donneText):
	pli = new_pli
	entame = new_entame
	previousWinner = new_previousWinner
	previousPli = new_previousPli.duplicate(true)
	previousToken = new_previousToken
	token = new_token
	updateCurPlayerColor()
	scores = new_scores.duplicate(true)
	scoreDonne = new_scoreDonne.duplicate(true)
	echecContrat = new_echecContrat
	partieFinie = new_partieFinie
	gameEnded = new_gameEnded
	aFaitMatch = new_aFaitMatch.duplicate(true)
	aFaitGenerale = new_aFaitGenerale.duplicate(true)
	currentContrat = new_currentContrat.duplicate(true)
	previousContrat = new_previousContrat.duplicate(true)
	playedCards = new_playedCards.duplicate(true)
	$CorrigerContrat.hide()
	$HistoriqueRect/Historique.bbcode_text = new_historiqueText
	$LastDonneRect/LastDonne.bbcode_text = new_lastDonneText
	$DonneRect/Donne.bbcode_text = new_donneText
	var my_seat = my_info["seat"]
	if my_info["name"] == "__spectator__":
		my_seat = players[1]["seat"]
	if my_seat%2 != players[1]["seat"]%2:
		if len(currentContrat) != 0:
			if currentContrat[2] == "Nous":
				currentContrat[2] = "Eux"
			else:
				currentContrat[2] = "Nous"
		if len(previousContrat) != 0:
			if previousContrat[2] == "Nous":
				previousContrat[2] = "Eux"
			else:
				previousContrat[2] = "Nous"
		aFaitMatch = {"Nous":aFaitMatch["Eux"],"Eux":aFaitMatch["Nous"]}
		scores = {"Nous":scores["Eux"],"Eux":scores["Nous"]}
		scoreDonne = {"Nous":scoreDonne["Eux"],"Eux":scoreDonne["Nous"]}
		$HistoriqueRect/Historique.bbcode_text = exchangeGroup($HistoriqueRect/Historique.bbcode_text)
		$LastDonneRect/LastDonne.bbcode_text = exchangeGroup($LastDonneRect/LastDonne.bbcode_text)
		$DonneRect/Donne.bbcode_text = exchangeGroup($DonneRect/Donne.bbcode_text)
	if pli == 0 and len(playedCards) == 0:
		currentContrat = previousContrat.duplicate(true)
		if Globals.affichagePoints == true:
			$DonneRect/Donne.bbcode_text = """Contrat Actuel[table=3]
			[cell]| [/cell]
			[cell]| Nous : 0 [/cell]
			[cell]| Eux : 0 [/cell]
			[/table]"""
		else:
			$DonneRect/Donne.bbcode_text = """Contrat Actuel[table=3]
			[cell]| [/cell]
			[cell]| Nous : / [/cell]
			[cell]| Eux : / [/cell]
			[/table]"""
	redrawPli()
	if pli != 0:
		redrawLastPli()
	if get_tree().is_network_server():
		updateResetReady(1)
	else:
		if my_info["name"] != "__spectator__":
			rpc_id(1,"updateResetReady",get_tree().get_network_unique_id())


# Exchange "Nous" and "Eux" in scoring text
func exchangeGroup(txt):
	var array = txt.split("\n")
	var n = len(array)
	for i in range(1,n-1,3):
		if array[i].find("Nous") != -1:
			array[i] = array[i].replace("Nous", "Eux")
		else:
			array[i] = array[i].replace("Eux", "Nous")
		var tmp1 = array[i+1]
		var tmp2 = array[i+2]
		array[i+1] = tmp2
		array[i+2] = tmp1
		array[i+1] = array[i+1].replace("Eux", "Nous")
		array[i+2] = array[i+2].replace("Nous", "Eux")
	return combine(array)

# Combine array of lines of text into one string
func combine(array):
	var out = ""
	var n = len(array)
	for i in range(0,n):
		if i != n-1:
			out += (array[i] + "\n")
		else:
			out += array[i]
	return out
	
func redrawPli():
	$You/PlayedCard.hide()
	$Right/PlayedCard.hide()
	$Left/PlayedCard.hide()
	$Top/PlayedCard.hide()
	var n = len(playedCards)
	var seatToRedraw = entame
	if previousWinner != 0:
		seatToRedraw = previousWinner
	if n != 0:
		for i in range(0,n):
			var color = playedCards[i][0]
			var nb = playedCards[i][1]
			if seatToRedraw == relativePlayers["You"]["seat"]:
				$You/PlayedCard/TextureButton.set_texture(color,nb)
				$You/PlayedCard.show()
			elif seatToRedraw == relativePlayers["Right"]["seat"]:
				$Right/PlayedCard/TextureButton.set_texture(color,nb)
				$Right/PlayedCard.show()
			elif seatToRedraw == relativePlayers["Left"]["seat"]:
				$Left/PlayedCard/TextureButton.set_texture(color,nb)
				$Left/PlayedCard.show()
			else:
				$Top/PlayedCard/TextureButton.set_texture(color,nb)
				$Top/PlayedCard.show()
			if seatToRedraw == 4:
				seatToRedraw = 1
			else:
				seatToRedraw += 1


func redrawLastPli():
	$You/LastPlayedCard.hide()
	$Right/LastPlayedCard.hide()
	$Left/LastPlayedCard.hide()
	$Top/LastPlayedCard.hide()
	var seatToRedraw = previousToken
	for i in range(0,4):
		var color = previousPli[i][0]
		var nb = previousPli[i][1]
		if seatToRedraw == relativePlayers["You"]["seat"]:
			$You/LastPlayedCard/TextureButton.set_texture(color,nb)
		elif seatToRedraw == relativePlayers["Right"]["seat"]:
			$Right/LastPlayedCard/TextureButton.set_texture(color,nb)
		elif seatToRedraw == relativePlayers["Left"]["seat"]:
			$Left/LastPlayedCard/TextureButton.set_texture(color,nb)
		else:
			$Top/LastPlayedCard/TextureButton.set_texture(color,nb)
		if seatToRedraw == 4:
			seatToRedraw = 1
		else:
			seatToRedraw += 1
				
remote func updateResetReady(id):
	if get_tree().is_network_server():
		receivedResetReady[id] = true
		if len(receivedResetReady) == 4:
			receivedResetReady = {}
			# Si quelqu'un se déconnecte au début d'une donne
			if pli == 0 and len(playedCards) == 0:
				playedCardsDonne = []
				mises()
			# Si quelqu'un se déconnecte pendant un envoi de carte jouée, mais que la carte est reçue
			# par le serveur
			elif updatingPlayedCards == 1:
				receivedPlayedCards = {}
				rpc("endPliRecovery")
				endPliRecovery()
			# Sinon
			else:
				resumeDonne()

remote func endPliRecovery():
	var tokenStart = entame
	if previousWinner != 0:
		tokenStart = previousWinner
	if token == tokenStart:
		disableCards()
		yield(get_tree().create_timer(2.0), "timeout")
		$You/PlayedCard.hide()
		$Right/PlayedCard.hide()
		$Left/PlayedCard.hide()
		$Top/PlayedCard.hide()
		
	if get_tree().is_network_server():
		endReceivedPlayedCards(1)
	else:
		if my_info["name"] != "__spectator__":
			rpc_id(1,"endReceivedPlayedCards", get_tree().get_network_unique_id())
		
func isPlayed(card,lst):
	for i in range(0,len(lst)):
		if str(card[0]) == str(lst[i][0]) and str(card[1]) == str(lst[i][1]):
			return true
	return false

func resendCards():
	if get_tree().is_network_server():
		var toResend = cardLst.slice(0,8)
		var toRemoveIdx = []
		for i in range(0,len(toResend)):
			var card = toResend[i]
			if isPlayed(card,playedCardsDonne) == true:
				toRemoveIdx.append(i)
		toRemoveIdx.sort()
		for i in range(len(toRemoveIdx)-1,-1,-1):
			var idx = toRemoveIdx[i]
			toResend.remove(idx)
		resetMyCards(toResend)
		var min_idx = 9
		var max_idx = 17
		for seat in range(1,5):
			var playerId = getSeatId(seat)
			if playerId != 1:
				toResend = cardLst.slice(min_idx,max_idx)
				toRemoveIdx = []
				for i in range(0,len(toResend)):
					var card = toResend[i]
					if isPlayed(card,playedCardsDonne) == true:
						toRemoveIdx.append(i)
				toRemoveIdx.sort()
				for i in range(len(toRemoveIdx)-1,-1,-1):
					var idx = toRemoveIdx[i]
					toResend.remove(idx)
				rpc_id(playerId, "resetMyCards", toResend)
				min_idx = max_idx + 1
				max_idx = min_idx + 8

remote func resetMyCards(new_cards):
	my_cards = new_cards.duplicate(true)
	my_cards.sort_custom(self, "cardComparison")
	updateCards()
	
################ End #####################	

func initDonne():
	if get_tree().is_network_server():
		shuffleCards()
		giveCards()
		playedCardsDonne = []
		mises()

func mises():
	if get_tree().is_network_server():
		if players[1]["seat"] == entame:
			afficherMises()
		else:
			rpc_id(getSeatId(entame),"afficherMises")

remote func afficherMises():
	$Entame.show()
	$Valider.reset()
	$Valider.show()

func cacherMises():
	$Entame.hide()
	$Valider.hide()
		
func shuffleCards():
	if get_tree().is_network_server():
		cardLst.shuffle()

func giveCards():
	if get_tree().is_network_server():
		receiveCards(cardLst.slice(0,8))
		var min_idx = 9
		var max_idx = 17
		for seat in range(1,5):
			var playerId = getSeatId(seat)
			if playerId != 1:
				rpc_id(playerId, "receiveCards", cardLst.slice(min_idx,max_idx))
				min_idx = max_idx + 1
				max_idx = min_idx + 8

remote func receiveCards(cards):
	if gameStarted == false:
		gameStarted = true
	my_cards = cards.duplicate(true)
	my_cards.sort_custom(self, "cardComparison")
	updateCards()

	
remote func updateCards():
	var n = len(my_cards)
	if n == 9:
		for i in range(1,10):
			get_node("You/Hand/Card" + str(i) + "/TextureButton")._ready()
			get_node("You/Hand/Card" + str(i) + "/TextureButton").set_texture(my_cards[i-1][0],my_cards[i-1][1])
			get_node("You/Hand/Card" + str(i) + "/TextureButton").show()
	if n < 9:
		var decalage = round((9-n)/2)
		var shownCards = 0
		for i in range(1,10):
			if i < decalage+1:
				get_node("You/Hand/Card" + str(i) + "/TextureButton").hide()
			else:
				if shownCards < n:
					get_node("You/Hand/Card" + str(i) + "/TextureButton").set_texture(my_cards[i-1-decalage][0],my_cards[i-1-decalage][1])
					shownCards += 1
				else:
					get_node("You/Hand/Card" + str(i) + "/TextureButton").hide()
	
func getSeatId(seatNb):
	for playerId in players:
		if players[playerId]["seat"] == seatNb:
			return playerId
	return -1


func _on_Valider_clicked(instance):
	var contrat = [$Valider/PointRect/Point.value,$Valider/AtoutRect/Atout.value,$Valider/EquipeRect/Equipe.value,$Valider/CoincheRect/Coinche.value]
	var send = true
	for i in contrat:
		if i == null or i == "Passe":
			send = false
	if contrat[0] == "Passe" and contrat[1] == "Passe" and contrat[2] == "Passe" and contrat[3] == "Passe":
		send = true
	if send == true:
		cacherMises()
		if contrat[0] != "Passe":
			$CorrigerContrat.show()
		if get_tree().is_network_server():
			makeUpdateContrat(contrat)
		else:
			rpc_id(1,"makeUpdateContrat",contrat)

func _on_CorrigerContrat_clicked(instance):
	if get_tree().is_network_server():
		undoContrat()
	else:
		rpc_id(1,"undoContrat")
		
remote func undoContrat():
	if get_tree().is_network_server():
		resendData()

remote func makeUpdateContrat(contrat):
	if get_tree().is_network_server():
		rpc("updateContrat",contrat)
		updateContrat(contrat)

remote func endMakeUpdateContrat(id):
	if get_tree().is_network_server():
		receivedUpdateContrat[id] = true
		if len(receivedUpdateContrat) == 4:
			receivedUpdateContrat = {}
			if _4xPasse == false:
				resumeDonne()
			else:
				initDonne()
			
remote func updateContrat(contrat):
	if contrat[0] != "Passe":
		_4xPasse = false
		var entameId = getSeatId(entame)
		previousContrat = currentContrat.duplicate(true)
		currentContrat = contrat.duplicate(true)
		var my_seat = my_info["seat"]
		if my_info["name"] == "__spectator__":
			my_seat = players[1]["seat"]
		if players[entameId]["seat"]%2 != my_seat:
			if currentContrat[2] == "Nous":
				currentContrat[2] = "Eux"
			else:
				currentContrat[2] = "Nous"
		if Globals.affichagePoints == true:
			$DonneRect/Donne.bbcode_text = """Contrat Actuel[table=3]
			[cell]| %s [/cell]
			[cell]| Nous : %s [/cell]
			[cell]| Eux : %s [/cell]
			[/table]""" % [currentContrat[2] + " " + currentContrat[0] + getAtoutSymbol(currentContrat[1]) + getCoincheLetter(currentContrat[3]), 0,0]
		else:
			$DonneRect/Donne.bbcode_text = """Contrat Actuel[table=3]
			[cell]| %s [/cell]
			[cell]| Nous : %s [/cell]
			[cell]| Eux : %s [/cell]
			[/table]""" % [currentContrat[2] + " " + currentContrat[0] + getAtoutSymbol(currentContrat[1]) + getCoincheLetter(currentContrat[3]), "/","/"]
	else:
		_4xPasse = true
		updateEntame()
	if get_tree().is_network_server():
		endMakeUpdateContrat(1)
	else:
		if my_info["name"] != "__spectator__":
			rpc_id(1,"endMakeUpdateContrat", get_tree().get_network_unique_id())
			
remote func resumeDonne():
	if get_tree().is_network_server():
		copyPlayedCardsDonne = playedCardsDonne.duplicate(true)
		copyPlayedCards = playedCards.duplicate(true)
		var currentPlayerId = getSeatId(token)
		disableCards()
		rpc("disableCards")
		if currentPlayerId != 1:
			rpc_id(currentPlayerId, "playCard")
		else:
			playCard()

remote func playCard():
	$You.disableCards()
	$You.updatePlayable(playedCards,currentContrat[1])

remote func disableCards():
	$You.disableCards()
	
func sendPlayedCard(color,nb):
	$You.disableCards()
	$CorrigerContrat.hide()
	my_cards.erase([color,nb])
	updateCards()
	if get_tree().is_network_server():
		updatePlayedCards(color,nb)
	else:
		rpc_id(1,"updatePlayedCards",color,nb)

remote func updatePlayedCards(color,nb):
	if get_tree().is_network_server():
		updatingPlayedCards = 0
		rpc("updatePlayedCards",color,nb)
		playedCardsDonne.append([color,nb])
	playedCards.append([color,nb])
	if get_tree().is_network_server():
		updatingPlayedCards = 1
	if token == relativePlayers["You"]["seat"]:
		$You/PlayedCard/TextureButton.set_texture(color,nb)
		$You/PlayedCard.show()
	elif token == relativePlayers["Right"]["seat"]:
		$Right/PlayedCard/TextureButton.set_texture(color,nb)
		$Right/PlayedCard.show()
	elif token == relativePlayers["Left"]["seat"]:
		$Left/PlayedCard/TextureButton.set_texture(color,nb)
		$Left/PlayedCard.show()
	else:
		$Top/PlayedCard/TextureButton.set_texture(color,nb)
		$Top/PlayedCard.show()
		
		
	var tokenStart = entame
	if previousWinner != 0:
		tokenStart = previousWinner
	if token == 4:
		token = 1
	else:
		token += 1
	
	if token != tokenStart:
		updateCurPlayerColor()
		
	if token == tokenStart:
		disableCards()
		yield(get_tree().create_timer(2.5), "timeout")
		previousPli = playedCards.duplicate(true)
		previousToken = token
		updateDernierPli()
		$You/PlayedCard.hide()
		$Right/PlayedCard.hide()
		$Left/PlayedCard.hide()
		$Top/PlayedCard.hide()
		
	if get_tree().is_network_server():
		endReceivedPlayedCards(1)
	else:
		if my_info["name"] != "__spectator__":
			rpc_id(1,"endReceivedPlayedCards", get_tree().get_network_unique_id())

func updateDernierPli():
	$You/LastPlayedCard/TextureButton.set_texture($You/PlayedCard/TextureButton.getColor(), $You/PlayedCard/TextureButton.getNb())
	$Right/LastPlayedCard/TextureButton.set_texture($Right/PlayedCard/TextureButton.getColor(), $Right/PlayedCard/TextureButton.getNb())
	$Left/LastPlayedCard/TextureButton.set_texture($Left/PlayedCard/TextureButton.getColor(), $Left/PlayedCard/TextureButton.getNb())
	$Top/LastPlayedCard/TextureButton.set_texture($Top/PlayedCard/TextureButton.getColor(), $Top/PlayedCard/TextureButton.getNb())

func _on_DernierPli_mouse_entered():
	showDernierPli()

func _on_DernierPli_mouse_exited():
	hideDernierPli()
	
func showDernierPli():
	if pli != 0:
		$You/LastPlayedCard.show()
		$Right/LastPlayedCard.show()
		$Left/LastPlayedCard.show()
		$Top/LastPlayedCard.show()
	
func hideDernierPli():
	$You/LastPlayedCard.hide()
	$Right/LastPlayedCard.hide()
	$Left/LastPlayedCard.hide()
	$Top/LastPlayedCard.hide()
	
	
remote func endReceivedPlayedCards(id):
	if get_tree().is_network_server():
		receivedPlayedCards[id] = true
		if len(receivedPlayedCards) == 4:
			receivedPlayedCards = {}
			updatingPlayedCards = -1
			var tokenStart = entame
			if previousWinner != 0:
				tokenStart = previousWinner
			if token == tokenStart:
				if pli == 8:
					winnerPli(true)
				else:
					winnerPli(false)
			else:
				resumeDonne()


func pointsCard(color,nb):
	var atout = currentContrat[1]
	if atout == "Coeur":
		atout = "H"
	elif atout == "Carreau":
		atout = "D"
	elif atout == "Pique":
		atout = "S"
	else:
		atout = "C"
	nb = habilleToInt(nb)
	if nb == 9:
		if color == atout:
			return 14
		else:
			return 0
	elif nb == 10:
		return 10
	elif nb == 12:
		if color == atout:
			return 20
		else:
			return 2
	elif nb == 13:
		return 3
	elif nb == 14:
		return 4
	elif nb == 15:
		return 11
	else:
		return 0
		
remote func winnerPli(dernierePli):
	if get_tree().is_network_server():
		var atout = currentContrat[1]
		if atout == "Coeur":
			atout = "H"
		elif atout == "Carreau":
			atout = "D"
		elif atout == "Pique":
			atout = "S"
		else:
			atout = "C"
		var winner = 0
		var highestNb = 0
		var isAtout = false
		for card in playedCards:
			if card[0] == atout:
				isAtout = true
		if isAtout == true:
			for i in range(1,5):
				if playedCards[i-1][0] == atout and winner == 0:
					winner = i
					highestNb = playedCards[i-1][1]
				else:
					if playedCards[i-1][0] == atout and atoutComparison(highestNb,playedCards[i-1][1]):
						highestNb = playedCards[i-1][1]
						winner = i
		else:
			for i in range(1,5):
				if i == 1:
					winner = 1
					highestNb = playedCards[0][1]
				else:
					if playedCards[i-1][0] == playedCards[0][0] and nbComparison(highestNb,playedCards[i-1][1]):
						highestNb = playedCards[i-1][1]
						winner = i
		# winner gives the player who wins the pli, relatively to the order of play.
		# Hence, if winner = 1, the player who started the pli won the pli.
		# If winner = 2, it's the one after the guy who started etc...
		# Here, we convert winner to the corresponding seatNb
		winner += token-1
		if winner > 4:
			winner -= 4
		# Compute points of pli
		var pointsPli = 0
		if dernierePli == true:
			pointsPli += 5
		for card in playedCards:
			pointsPli += pointsCard(card[0],card[1])
		# Update donne's score
		updateScoreDonne(winner,pointsPli,dernierePli)
		rpc("updateScoreDonne",winner,pointsPli,dernierePli)

remote func updateScoreDonne(winner,pointsPli,dernierePli):
	var my_seat = my_info["seat"]
	if my_info["name"] == "__spectator__":
		my_seat = players[1]["seat"]
		
	if winner%2 == my_seat%2:
		scoreDonne["Nous"] += pointsPli
	else:
		scoreDonne["Eux"] += pointsPli
	
	# Check if match or generale is failed
	if previousWinner == 0:
		aFaitGenerale = {1:false,2:false,3:false,4:false}
		aFaitGenerale[winner] = true
		aFaitMatch = {"Nous":false,"Eux":false}
		if winner%2 == my_seat%2:
			aFaitMatch["Nous"] = true
		else:
			aFaitMatch["Eux"] = true

	if previousWinner != 0:
		if winner != previousWinner:
			aFaitGenerale = {1:false,2:false,3:false,4:false}
		if winner%2 != previousWinner%2:
			aFaitMatch = {"Nous":false,"Eux":false}
	
	var contratGroup = currentContrat[2]
	var oppositeGroup
	if contratGroup == "Nous":
		oppositeGroup = "Eux"
	else:
		oppositeGroup = "Nous"
	
	# Update contract value
	var valeurContrat = currentContrat[0]
	if valeurContrat != "Match" and valeurContrat != "Générale":
		valeurContrat = int(currentContrat[0])
	else:
		if valeurContrat == "Match":
			valeurContrat = 250
		elif valeurContrat == "Générale":
			valeurContrat = 500
	
	if currentContrat[3] == "Oui":
		valeurContrat *= 2
	if currentContrat[3] == "Surcoinche":
		valeurContrat *= 4
	
	# Check if contract is failed
	if currentContrat[0] != "Match" and currentContrat[0] != "Générale" and int(currentContrat[0]) <= 160:
		if int(currentContrat[0]) > 157-scoreDonne[oppositeGroup]:
			echecContrat = true

	if echecContrat == false and currentContrat[0] == "Match":
		if aFaitMatch[contratGroup] == false:
			echecContrat = true
		
	if echecContrat == false and currentContrat[0] == "Générale":
		var contratGroupMod = 0
		var contratGroupSeat1 = 0
		var contratGroupSeat2 = 0
		if contratGroup == "Nous":
			contratGroupMod = my_seat%2
		else:
			contratGroupMod = (my_seat+1)%2
		if contratGroupMod == 0:
			contratGroupSeat1 = 2
			contratGroupSeat2 = 4
		else:
			contratGroupSeat1 = 1
			contratGroupSeat2 = 3
		if aFaitGenerale[contratGroupSeat1] == false and aFaitGenerale[contratGroupSeat2] == false:
			echecContrat = true
			
	# Fin de donne si contrat chuté.
	if echecContrat == true:
		dernierePli = true
	
	# Fin de donne si coinche échoue.
	if currentContrat[0] != "Match" and currentContrat[0] != "Générale" and int(currentContrat[0]) <= 160 and currentContrat[3] != "Non":
			if scoreDonne[contratGroup] >= int(currentContrat[0]):
				dernierePli = true
					
	# End game check (see also line 906 for Match, Generale, C, SC cases)
	if partieFinie == false:
		if currentContrat[3] == "Non" and currentContrat[0] != "Match" and currentContrat[0] != "Générale":
			var tmpScoreDonne = {}
			tmpScoreDonne[contratGroup] = 0
			tmpScoreDonne[oppositeGroup] = arondi(scoreDonne[oppositeGroup])
			if scoreDonne[contratGroup] >= int(currentContrat[0]):
				tmpScoreDonne[contratGroup] = arondi(scoreDonne[contratGroup] + valeurContrat)
			if scores[oppositeGroup] + tmpScoreDonne[oppositeGroup] >= 2000:
				if scores[contratGroup] + tmpScoreDonne[contratGroup] < 2000:
					partieFinie = true
					partieWinner = oppositeGroup
			if scores[oppositeGroup] + tmpScoreDonne[oppositeGroup] < 2000:
				if scores[contratGroup] + tmpScoreDonne[contratGroup] >= 2000:
					partieFinie = true
					partieWinner = contratGroup
			# Cette situation ne peut pas arriver, donc je la commente.
#			if scores[oppositeGroup] + tmpScoreDonne[oppositeGroup] >= 2000:
#				if scores[contratGroup] + tmpScoreDonne[contratGroup] >= 2000:
#					partieFinie = true
#					partieWinner = currentContrat[2]
	
	# Fin de la donne. Mise à jour correcte des scores de la donne en cas de Match/Générale.
	if echecContrat == false and dernierePli == true:
		if aFaitMatch[contratGroup] == true:
				scoreDonne[contratGroup] = 250
		for seatId in aFaitGenerale:
			if aFaitGenerale[seatId] == true: 
				scoreDonne[contratGroup] = 500
					
	# Fin de la donne. Mise à jour de l'affichage LastDonne avec les points courants (plutôt que les points arrondis avec la valeur du contrat)
	if dernierePli == true:
		$LastDonneRect/LastDonne.bbcode_text = """Dernier Contrat[table=3]
		[cell]| %s [/cell]
		[cell]| Nous : %s [/cell]
		[cell]| Eux : %s [/cell]
		[/table]""" % [currentContrat[2] + " " + currentContrat[0] + getAtoutSymbol(currentContrat[1]) + getCoincheLetter(currentContrat[3]), scoreDonne["Nous"], scoreDonne["Eux"]]
		
	# Fin de la donne. Comptage des points dans toutes les situations possibles.
	if echecContrat == false and dernierePli == true and currentContrat[3] == "Non":
			scoreDonne[contratGroup] += valeurContrat
			scoreDonne[contratGroup] = arondi(scoreDonne[contratGroup])
			scoreDonne[oppositeGroup] = arondi(scoreDonne[oppositeGroup])
			
	if echecContrat == false and dernierePli == true and currentContrat[3] != "Non":
		scoreDonne[oppositeGroup] = 0
		scoreDonne[contratGroup] = valeurContrat + 160
		
	if echecContrat == true:
		scoreDonne[contratGroup] = 0
		scoreDonne[oppositeGroup] = valeurContrat + 160
	
	# Pourrait être déplacé ligne 865 avec l'affichage de LastDonne, mais ça change pas grand chose.
	if Globals.affichagePoints == true:
		$DonneRect/Donne.bbcode_text = """Contrat Actuel[table=3]
		[cell]| %s [/cell]
		[cell]| Nous : %s [/cell]
		[cell]| Eux : %s [/cell]
		[/table]""" % [currentContrat[2] + " " + currentContrat[0] + getAtoutSymbol(currentContrat[1]) + getCoincheLetter(currentContrat[3]), scoreDonne["Nous"], scoreDonne["Eux"]]

	previousWinner = winner
	token = previousWinner
	updateCurPlayerColor()
	playedCards = []
	pli += 1
		
	if dernierePli == true:
		pli = 0
		previousWinner = 0
		echecContrat = false
		updateEntame()
		scores["Nous"] += scoreDonne["Nous"]
		scores["Eux"] += scoreDonne["Eux"]
		$HistoriqueRect/Historique.bbcode_text = $HistoriqueRect/Historique.bbcode_text.left(len($HistoriqueRect/Historique.bbcode_text)-8)
		$HistoriqueRect/Historique.bbcode_text += """[cell]| %s [/cell]
		[cell]| Nous : %s [/cell]
		[cell]| Eux : %s [/cell]
		[/table]""" % [currentContrat[2] + " " + currentContrat[0] + getAtoutSymbol(currentContrat[1]) + getCoincheLetter(currentContrat[3]), scores["Nous"], scores["Eux"]]	
		
		if Globals.affichagePoints == true:
			$DonneRect/Donne.bbcode_text = """Contrat Actuel[table=3]
			[cell]| [/cell]
			[cell]| Nous : 0 [/cell]
			[cell]| Eux : 0 [/cell]
			[/table]"""
		else:
			$DonneRect/Donne.bbcode_text = """Contrat Actuel[table=3]
			[cell]| [/cell]
			[cell]| Nous : / [/cell]
			[cell]| Eux : / [/cell]
			[/table]"""
		
		playedCards = []
		scoreDonne = {"Nous":0,"Eux":0}
		
		# End game check 
		if partieFinie == false:
			if scores["Nous"] >= 2000:
				partieFinie = true
				partieWinner = "Nous"
			if scores["Eux"] >= 2000:
				partieFinie = true
				partieWinner = "Eux"
	
	if partieFinie == true and gameEnded == false:
		if partieWinner == "Nous":
			$Victoire.show()
		else:
			$Defaite.show()
		yield(get_tree().create_timer(10.0), "timeout")
		$Victoire.hide()
		$Defaite.hide()
		gameEnded = true
			
	if get_tree().is_network_server():
		endUpdateScoreDonne(1)
	else:
		if my_info["name"] != "__spectator__":
			rpc_id(1,"endUpdateScoreDonne", get_tree().get_network_unique_id())

	
	
remote func endUpdateScoreDonne(id):
	if get_tree().is_network_server():
		receivedEndPli[id] = true
		if len(receivedEndPli) == 4:
			receivedEndPli = {}
			endPli()

remote func endPli():
	if get_tree().is_network_server():
		if pli == 0:
			initDonne()
		else:
			resumeDonne()

remote func updateEntame():
	if entame == 4:
		entame = 1
	else:
		entame += 1
	token = entame
	updateCurPlayerColor()


remote func updateCurPlayerColor():
	$You.disableEntame()
	$Right.disableEntame()
	$Left.disableEntame()
	$Top.disableEntame()
	if token == relativePlayers["You"]["seat"]:
		$You.enableEntame()
	elif token == relativePlayers["Right"]["seat"]:
		$Right.enableEntame()
	elif token == relativePlayers["Left"]["seat"]:
		$Left.enableEntame()
	else:
		$Top.enableEntame()

	
########## Helper functions ##################

func getAtoutSymbol(color):
	if color == "Trèfle" or color == "C":
		return "♣"
	elif color == "Coeur" or color == "H":
		return "♥"
	elif color == "Pique" or color == "S":
		return "♠"
	else:
		return "♦"

func getCoincheLetter(x):
	if x == "Non":
		return ""
	elif x == "Oui":
		return "C"
	else:
		return "SC"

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
	
# 6 < 7 < 8 < 9 < 10 < J < Q < K < A
func nbComparison(a,b):
	a = habilleToInt(a)
	b = habilleToInt(b)
	return (a <= b)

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
	
# D < S < H < C
func colorComparison(a, b):
	if a == b:
		return true
	elif a == "D":
		return true
	elif a == "S" and b != "D":
		return true
	elif a == "H" and b != "D" and b != "S":
		return true
	elif a == "C" and b == "C":
		return true
	else:
		return false

func cardComparison(a,b):
	if colorComparison(a[0],b[0]) and a[0] != b[0]:
		return true
	if a[0] == b[0] and nbComparison(a[1],b[1]):
		return true
	return false

func arondi(x):
	if x%10 >= 5:
		x += (10-x%10)
	else:
		x -= (x%10)
	return x


