
import "dotenv/config";
import Groq from "groq-sdk";

const groq = new Groq({
    apiKey: process.env.LLM_API_KEY
});

async function testGroq() {
    try {
        const response = await groq.chat.completions.create({
            messages: [
                {
                    role: "user",
                    content: "Hello! Are you connected?"
                }
            ],
            model: process.env.LLM_MODEL
        });

        console.log("GROQ CONNECTED SUCCESSFULLY!");
        console.log(response.choices[0].message.content);

    } catch (error) {
        console.error("GROQ CONNECTION FAILED");
        console.error(error.message);
    }
}

testGroq();
