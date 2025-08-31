import { ilike, eq } from 'drizzle-orm';
import  { db } from './db/index.js'
import { todosTable } from './db/schema.js'
import { InferenceClient } from '@huggingface/inference';
import { env } from 'process';
import readlineSync from 'readline-sync'

const client = new InferenceClient(process.env.HUGGING_FACE_KEY);

async function getAllTodos() {
    const todos = await db.select().from(todosTable);
    return todos;
}

async function createTodo(todo) {
   const [result]= await db.insert(todosTable).values({
        todo,
    }).returning({
        id: todosTable.id
    })
    return result.id
}

async function searchTodo(search) {
     await db.select().from(todosTable).where(ilike(todosTable.todo, `%${search}`));
}

async function deleteTodoById(id) {
    const todos = await db.delete(todosTable).where(eq(todosTable.id, id))
    return todos;
}

const tools = {
    getAllTodos: getAllTodos,
    createTodo: createTodo,
    searchTodo: searchTodo,
    deleteTodoById: deleteTodoById
}

const SYSTEM_PROMPT= `
You are an To-Do List Assistant with START, PLAN, ACTION, Observation and Output State.
Wait for the user prompt and first PLAN using available tools.
After Planing, Take the action with appropriate tools and wait for observation based on Action.
Once you get the observations, Return the AI repsonse based on START prompt and observations

You can manage tasks by adding, viewing, updating and deleting the tasks.
You must strictly follow the JSON ouput format.
You must **always respond ONLY with valid JSON**. 
Do not include explanations, natural language, or reasoning outside JSON. 
Todo DB Schema:
id: Int and Primary Key
todo: String
createdAt: Date Time
updatedAt: Date Time

Available Tools:
 - getAllTools(): Returns all the Todos from the Database
 - createTodo(todo: string): Creates a new Todo in the DB and takes todo as the string and returns the id of the created todo
 - deleteTodoById(id: string): Delete the todo by ID given in the DB
 - searchTodo(search: string): Search for all Todos matching the query string using iLike operator in DB

 Example(for format only, DO NOT CONTINUE IT):
 START
 { "type": "user", "user": "Add a task for shopping gorceries."}
 { "type": "plan", "plan": "I will try to get more context on what user needs to shop."}
 { "type": "output", "output": "Can you tell me what all itmes you want to shop for."}
 { "type": "user", "user": "I want to shop for milk, chocolate, chips and shampoo."}
 { "type": "plan", "plan": "I will use createTodo to create a new todo in DB."}
 { "type": "action", "function":"cerateTodo", "input": "Shopping for milk, chocolate, chips and shampoo."}
 { "type": "observation", "observation":"2" }
 { "type": "output", "output": "Your todo has been added successfully."}

 These are just the examples dont take it literally you can get any task the user want to add, view, update and delete.
`
const messages = [{ role: 'system', content: SYSTEM_PROMPT}]

while(true){
    const query = readlineSync.question('>> ');
    const userMessage = {
        type: 'user',
        user: query,
    };
    messages.push({ role: 'user', content: JSON.stringify(userMessage)});

    while(true){
        const chat = await client.chatCompletion({
            model: 'mistralai/Mistral-7B-Instruct-v0.3',
            messages:  messages,
            response_format: {type: 'json_object'}
        })
        const result = chat.choices[0].message.content;
        messages.push({ role:'assistant', content: result });

        console.log(`\n\n\n--------START-AI---------`)
        console.log(result)
        console.log(`\n\n\n--------END-AI---------`)

        const action = JSON.parse(result);

        if(action.type === 'output'){
            console.log(`🤖: ${action.output}`);
            break;
        } 
        else if(action.type === 'action'){
            const fn = tools[action.function];
            if (!fn) throw new Error('Invalid Tool call');
            const observation = await fn(action.input);
            const observationMessage = {
                type: 'observation',
                observation: observation
            }
            messages.push({ role: 'developer', content: JSON.stringify(observationMessage)});
        }
    }
}