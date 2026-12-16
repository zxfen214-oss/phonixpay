-- Place in ServerScriptService. Enable HTTP requests for this experience.
-- Store the same >=32-character random secret in:
--   Roblox Secrets store: PHONIXPAY_ROBLOX_KEY
--   Supabase Edge Function secrets: ROBLOX_API_KEY
-- No Supabase service-role key belongs in a Roblox script or client.

local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TextChatService = game:GetService("TextChatService")

local BRIDGE = "https://fmodxlwlybwqnptaizkg.supabase.co/functions/v1/roblox-link-v2"
local statusEvent = ReplicatedStorage:FindFirstChild("PhonixPayLinkStatus")
if not statusEvent then
	statusEvent = Instance.new("RemoteEvent")
	statusEvent.Name = "PhonixPayLinkStatus"
	statusEvent.Parent = ReplicatedStorage
end
assert(statusEvent:IsA("RemoteEvent"), "PhonixPayLinkStatus must be a RemoteEvent")

local command = TextChatService:FindFirstChild("PhonixPayLinkCommand")
if not command then
	command = Instance.new("TextChatCommand")
	command.Name = "PhonixPayLinkCommand"
	command.Parent = TextChatService
end
assert(command:IsA("TextChatCommand"), "PhonixPayLinkCommand must be a TextChatCommand")
command.PrimaryAlias = "/link"
command.DeliverMessage = false -- Keep the one-time code out of other players' chat.

local lastRequest = {}
local inFlight = {}
local function reply(player, message)
	if player.Parent == Players then
		statusEvent:FireClient(player, message)
	end
end

command.Triggered:Connect(function(textSource, message)
	-- TextSource.UserId is supplied by Roblox. Never accept a target user ID
	-- or username from RemoteEvent arguments or from the command text.
	local player = Players:GetPlayerByUserId(textSource.UserId)
	if not player then return end
	local code = string.match(message, "^/link%s+([%x%-]+)%s*$")
	code = code and string.upper(string.gsub(code, "%-", ""))
	if not code or #code ~= 10 then
		reply(player, "Use /link followed by the code from PhonixPay Settings.")
		return
	end
	if inFlight[player.UserId] or os.clock() - (lastRequest[player.UserId] or -100) < 10 then
		reply(player, "Please wait a few seconds before trying again.")
		return
	end
	lastRequest[player.UserId] = os.clock()
	inFlight[player.UserId] = true
	local ok, response = pcall(function()
		return HttpService:RequestAsync({
			Url = BRIDGE .. "/link",
			Method = "POST",
			Headers = {
				["Content-Type"] = "application/json",
				["x-roblox-key"] = HttpService:GetSecret("PHONIXPAY_ROBLOX_KEY"),
			},
			Body = HttpService:JSONEncode({
				code = code,
				robloxUserId = tostring(player.UserId),
				robloxUsername = player.Name,
			}),
		})
	end)
	inFlight[player.UserId] = nil
	if ok and response.Success then
		reply(player, "Your Roblox account is linked to PhonixPay. Settings will update automatically.")
	elseif ok and response.StatusCode == 503 then
		reply(player, "This game's PhonixPay connection needs to be configured by its owner.")
	else
		reply(player, "Linking could not be confirmed. Check the code in PhonixPay Settings and try again.")
	end
end)

Players.PlayerRemoving:Connect(function(player)
	lastRequest[player.UserId] = nil
	inFlight[player.UserId] = nil
end)
