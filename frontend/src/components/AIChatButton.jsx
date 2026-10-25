import { useState } from "react";


const INTRO_MESSAGE = {
  role: "assistant",
  text: "Hi! I'm your Finlytics AI Assistant. I'm not connected to a live AI service yet, so I can't answer real questions right now — but here's a preview of how the chat will work once I am."
};

const CANNED_REPLY = {
  role: "assistant",
  text: "Thanks for the message! Real, personalised answers will be available once this assistant is connected to an AI provider."
};


function AIChatButton() {

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([INTRO_MESSAGE]);
  const [draft, setDraft] = useState("");

  const handleSend = (event) => {

    event.preventDefault();

    const text = draft.trim();

    if (!text) return;

    setMessages((current) => [...current, { role: "user", text }, CANNED_REPLY]);
    setDraft("");

  };

  return (

    <>

      <button
        type="button"
        className="ai-chat-fab"
        onClick={() => setOpen((current) => !current)}
        aria-label={open ? "Close AI Assistant" : "Open AI Assistant"}
      >
        {open ? "✕" : "💬"}
      </button>

      {open && (

        <div className="ai-chat-panel">

          <div className="ai-chat-header">
            <span>🤖 Finlytics Assistant</span>
            <button
              type="button"
              className="ai-chat-close"
              onClick={() => setOpen(false)}
              aria-label="Close"
            >
              ✕
            </button>
          </div>

          <div className="ai-chat-messages">

            {messages.map((message, index) => (

              <div
                className={`ai-chat-bubble ${message.role === "user" ? "ai-chat-bubble-user" : "ai-chat-bubble-assistant"}`}
                key={index}
              >
                {message.text}
              </div>

            ))}

          </div>

          <form className="ai-chat-input-row" onSubmit={handleSend}>

            <input
              type="text"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Ask me anything about your finances..."
            />

            <button type="submit" aria-label="Send">➤</button>

          </form>

        </div>

      )}

    </>

  );

}

export default AIChatButton;
