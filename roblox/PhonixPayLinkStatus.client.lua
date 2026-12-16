-- Place in StarterPlayer > StarterPlayerScripts as a LocalScript.
-- Receives private, non-sensitive status messages from the server adapter.
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TextChatService = game:GetService("TextChatService")
local event = ReplicatedStorage:WaitForChild("PhonixPayLinkStatus")

event.OnClientEvent:Connect(function(message)
	if typeof(message) ~= "string" then return end
	local channels = TextChatService:FindFirstChild("TextChannels")
	local systemChannel = channels and channels:FindFirstChild("RBXSystem")
	if systemChannel then
		systemChannel:DisplaySystemMessage(message)
	else
		print("PhonixPay: " .. message)
	end
end)
