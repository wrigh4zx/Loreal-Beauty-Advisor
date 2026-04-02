/* DOM elements */
const chatForm = document.getElementById("chatForm");
const userInput = document.getElementById("userInput");
const chatWindow = document.getElementById("chatWindow");
const sendBtn = document.getElementById("sendBtn");

// System prompt: keeps the assistant focused on L'Oreal topics only.
const SYSTEM_PROMPT = `You are L'Oreal Beauty Advisor, a helpful assistant focused only on L'Oreal products, beauty routines, and recommendations.
Only answer questions about L'Oreal skincare, haircare, makeup, fragrance, ingredients, product usage, and step-by-step routines.
If a question is unrelated to L'Oreal beauty topics, politely refuse and redirect the user to ask about L'Oreal products or routines.
Give clear, practical, beginner-friendly answers.
When recommending products, explain why they fit the user's goals, skin/hair type, concerns, budget, and routine step.
Do not invent product claims, prices, availability, or medical advice. If unsure, say so clearly and suggest checking official L'Oreal product pages or consulting a professional for medical concerns.
Keep responses concise, friendly, and structured with simple steps when useful.`;

// Store conversation history so responses can stay in context.
const conversationHistory = [{ role: "system", content: SYSTEM_PROMPT }];

// Keywords to detect whether the question is about L'Oreal beauty topics.
const ALLOWED_TOPICS = [
  "l'oreal",
  "loreal",
  "beauty",
  "skincare",
  "skin care",
  "haircare",
  "hair care",
  "makeup",
  "fragrance",
  "routine",
  "serum",
  "moisturizer",
  "sunscreen",
  "shampoo",
  "conditioner",
  "foundation",
  "lipstick",
  "mascara",
  "ingredient",
  "acne",
  "dry skin",
  "oily skin",
];

/* Returns true if user message is related to L'Oreal beauty topics */
function isAllowedBeautyTopic(message) {
  const lowerMessage = message.toLowerCase();
  return ALLOWED_TOPICS.some((keyword) => lowerMessage.includes(keyword));
}

/* Add one message block to the chat window */
function addMessage(role, text) {
  const msg = document.createElement("div");
  msg.classList.add("msg", role);

  const label = role === "user" ? "You" : "Advisor";
  msg.textContent = `${label}: ${text}`;

  chatWindow.appendChild(msg);
  chatWindow.scrollTop = chatWindow.scrollHeight;
}

/* Toggle input/button state while waiting for an API response */
function setLoadingState(isLoading) {
  userInput.disabled = isLoading;
  sendBtn.disabled = isLoading;
}

// Set initial message
chatWindow.innerHTML = "";
addMessage("ai", "Hello! Ask me about L'Oreal products and beauty routines.");

/* Handle form submit */
chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();

  const userMessage = userInput.value.trim();
  if (!userMessage) {
    return;
  }

  addMessage("user", userMessage);
  userInput.value = "";

  if (!isAllowedBeautyTopic(userMessage)) {
    addMessage(
      "ai",
      "I can only help with L'Oreal products, beauty routines, and recommendations. Please ask a beauty-related question.",
    );
    userInput.focus();
    return;
  }

  conversationHistory.push({ role: "user", content: userMessage });
  setLoadingState(true);

  // Temporary loading message while waiting for API response.
  addMessage("ai", "Thinking...");

  const loadingMessage = chatWindow.lastElementChild;

  // When using Cloudflare, you'll need to POST a `messages` array in the body,
  // and handle the response using: data.choices[0].message.content

  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: "gpt-4o",
        messages: conversationHistory,
        temperature: 0.6,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      const apiMessage = data.error?.message || "Request failed.";
      throw new Error(apiMessage);
    }

    const aiMessage = data.choices?.[0]?.message?.content;
    const finalMessage = aiMessage || "Sorry, I could not generate a response.";

    // Save assistant reply so future answers include this context.
    conversationHistory.push({ role: "assistant", content: finalMessage });
    loadingMessage.textContent = `Advisor: ${finalMessage}`;
  } catch (error) {
    loadingMessage.textContent = `Advisor: Sorry, there was an error. ${error.message}`;
  } finally {
    setLoadingState(false);
    userInput.focus();
  }
});
