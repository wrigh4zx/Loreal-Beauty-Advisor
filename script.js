/* DOM elements */
const chatForm = document.getElementById("chatForm");
const userInput = document.getElementById("userInput");
const chatWindow = document.getElementById("chatWindow");
const sendBtn = document.getElementById("sendBtn");
const latestQuestion = document.getElementById("latestQuestion");

// Cloudflare Worker endpoint that proxies requests to OpenAI.
// Replace this with your deployed worker URL.
const WORKER_URL = "https://delicate-disk-bae6.wrigh4zx.workers.dev";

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
const USER_MEMORY_STORAGE_KEY = "loreal_chatbot_user_memory";

// Simple memory object for multi-turn conversations.
const userMemory = {
  name: "",
  recentQuestions: [],
};

/* Load memory from localStorage so it survives page refresh */
function loadUserMemory() {
  try {
    const savedMemory = localStorage.getItem(USER_MEMORY_STORAGE_KEY);
    if (!savedMemory) {
      return;
    }

    const parsedMemory = JSON.parse(savedMemory);
    if (typeof parsedMemory?.name === "string") {
      userMemory.name = parsedMemory.name;
    }

    if (Array.isArray(parsedMemory?.recentQuestions)) {
      userMemory.recentQuestions = parsedMemory.recentQuestions
        .filter((item) => typeof item === "string")
        .slice(-5);
    }
  } catch (error) {
    // Ignore storage errors and continue with empty memory.
  }
}

/* Save memory to localStorage after each user update */
function saveUserMemory() {
  try {
    localStorage.setItem(USER_MEMORY_STORAGE_KEY, JSON.stringify(userMemory));
  } catch (error) {
    // Ignore storage errors so chat still works.
  }
}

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

/* Returns true for short in-context follow-up replies in a beauty conversation */
function isLikelyFollowUpReply(message) {
  const lowerMessage = message.toLowerCase().trim();

  const followUpPatterns = [
    /^(yes|yeah|yep|no|nope|ok|okay|sure|thanks|thank you)[!. ]*$/i,
    /^(can you|could you|what about|which one|how often|why|how|and|also)\b/i,
    /\b(that|this|it|those|these|same one)\b/i,
  ];

  return followUpPatterns.some((pattern) => pattern.test(lowerMessage));
}

/* Returns true once user has already asked at least one beauty-related question */
function hasBeautyConversationContext() {
  return userMemory.recentQuestions.some((question) =>
    isAllowedBeautyTopic(question),
  );
}

/* Detect if the user is introducing their name */
function getNameFromMessage(message) {
  const trimmed = message.trim();

  const patterns = [
    /^my name is\s+(.+)$/i,
    /^i am\s+(.+)$/i,
    /^i'm\s+(.+)$/i,
    /^im\s+(.+)$/i,
  ];

  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match?.[1]) {
      // Keep the user's original capitalization and allow any name length.
      const rawName = match[1].trim();
      const cleanedName = rawName
        .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, "")
        .trim();
      return cleanedName;
    }
  }

  return "";
}

/* Save user memory details from the latest message */
function updateUserMemory(userMessage) {
  const detectedName = getNameFromMessage(userMessage);
  if (detectedName) {
    userMemory.name = detectedName;
  }

  // Keep a short list of recent questions for better follow-up answers.
  userMemory.recentQuestions.push(userMessage);
  if (userMemory.recentQuestions.length > 5) {
    userMemory.recentQuestions.shift();
  }

  saveUserMemory();
}

/* Build an extra system message so the model can use remembered details */
function buildMemoryContextMessage() {
  const nameLine = userMemory.name
    ? `User name: ${userMemory.name}.`
    : "User name: unknown.";

  const questionsLine = userMemory.recentQuestions.length
    ? `Recent user questions: ${userMemory.recentQuestions.join(" | ")}`
    : "Recent user questions: none yet.";

  return {
    role: "system",
    content: `Conversation memory:\n${nameLine}\n${questionsLine}`,
  };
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

/* Wait for the requested number of milliseconds */
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* Type the assistant response into the existing message bubble */
async function typeOutMessage(messageElement, text) {
  messageElement.classList.add("typing");
  messageElement.textContent = "Advisor: ";

  for (const character of text) {
    messageElement.textContent += character;
    chatWindow.scrollTop = chatWindow.scrollHeight;

    let delay = 18;
    if (character === " ") {
      delay = 10;
    } else if (/[,.!?]/.test(character)) {
      delay = 120;
    } else if (/[:;\n]/.test(character)) {
      delay = 70;
    }

    await wait(delay);
  }

  messageElement.classList.remove("typing");
}

/* Toggle input/button state while waiting for an API response */
function setLoadingState(isLoading) {
  userInput.disabled = isLoading;
  sendBtn.disabled = isLoading;
}

/* Restore the latest question label after refresh */
function restoreLatestQuestion() {
  if (!latestQuestion) {
    return;
  }

  const lastQuestion = userMemory.recentQuestions.at(-1);
  latestQuestion.textContent = lastQuestion
    ? `Latest Question: ${lastQuestion}`
    : "Latest Question: None yet";
}

// Set initial message
loadUserMemory();
restoreLatestQuestion();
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
  latestQuestion.textContent = `Latest Question: ${userMessage}`;
  userInput.value = "";

  updateUserMemory(userMessage);

  const isNameMessage = Boolean(getNameFromMessage(userMessage));
  const hasExistingBeautyContext = hasBeautyConversationContext();

  // After a beauty conversation starts, allow replies by default so natural
  // multi-turn messages do not get blocked by a strict keyword gate.
  if (
    !isAllowedBeautyTopic(userMessage) &&
    !isNameMessage &&
    !hasExistingBeautyContext
  ) {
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

  // Send the conversation to Cloudflare Worker.
  // The worker securely adds OPENAI_API_KEY server-side.

  try {
    const memoryContextMessage = buildMemoryContextMessage();
    const messagesForRequest = [
      conversationHistory[0],
      memoryContextMessage,
      ...conversationHistory.slice(1),
    ];

    const response = await fetch(WORKER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: messagesForRequest,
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

    // Reveal the finished answer as if it is being typed out.
    await typeOutMessage(loadingMessage, finalMessage);
  } catch (error) {
    loadingMessage.textContent = `Advisor: Sorry, there was an error. ${error.message}`;
  } finally {
    setLoadingState(false);
    userInput.focus();
  }
});
