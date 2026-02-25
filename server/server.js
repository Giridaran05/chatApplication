const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
app.use(cors());
app.use(express.json());

/* ---------------- DATABASE ---------------- */

mongoose.connect(
  "mongodb+srv://jdgiridaranlandt_db_user:ugb7YcE5oP92Op7G@slacklite-cluster.grlixwr.mongodb.net/slacklite?retryWrites=true&w=majority"
)
.then(() => console.log("MongoDB Connected"))
.catch(err => console.log("Mongo Error:", err));

/* ---------------- MODELS ---------------- */

const User = mongoose.model("User", {
  username: String,
  email: String,
  password: String
});
const Message = mongoose.model("Message", {
  roomId: String,
  message: String,
  username: String,
  image: String,
  file: String,          
  fileName: String,      // ✅ ADD
  createdAt: { type: Date, default: Date.now },
  seen: { type: Boolean, default: false }
});
/* ---------------- AUTH ROUTES ---------------- */

app.post("/register", async (req, res) => {
  try {
    const { username, email, password } = req.body;

    const exists = await User.findOne({ email });
    if (exists) return res.status(400).json("User already exists");

    const hashed = await bcrypt.hash(password, 10);

    const user = await User.create({ username, email, password: hashed });

    const token = jwt.sign({ id: user._id }, "secretkey");

    res.json({ user, token });

  } catch (err) {
    res.status(500).json(err.message);
  }
});

app.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email });
    if (!user) return res.status(400).json("User not found");

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(400).json("Invalid password");

    const token = jwt.sign({ id: user._id }, "secretkey");

    res.json({ user, token });

  } catch (err) {
    res.status(500).json(err.message);
  }
});

/* ---------------- SOCKET SERVER ---------------- */

const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: "*" }
});

/* ✅ PRESENCE STORAGE (socketId -> userId) */
const onlineUsers = new Map();

const PAGE_SIZE = 20;

io.on("connection", (socket) => {

  console.log("Socket Connected:", socket.id);

  /* USER ONLINE */
  socket.on("user_online", async (userId) => {
    onlineUsers.set(socket.id, userId);

    const uniqueUserIds = [...new Set(onlineUsers.values())];

    const users = await User.find(
      { _id: { $in: uniqueUserIds } },
      "_id username"
    );

    io.emit("online_users", users);
  });

  /* JOIN ROOM WITH PAGINATION */
  socket.on("join_room", async (roomId) => {
    socket.join(roomId);

    const history = await Message.find({ roomId })
      .sort({ createdAt: -1 })
      .limit(PAGE_SIZE);

    socket.emit("chat_history", history.reverse());
  });

  /* LOAD OLDER MESSAGES */
  socket.on("load_older_messages", async ({ roomId, oldestMessageDate }) => {

    const older = await Message.find({
      roomId,
      createdAt: { $lt: new Date(oldestMessageDate) }
    })
      .sort({ createdAt: -1 })
      .limit(PAGE_SIZE);

    socket.emit("older_messages", older.reverse());
  });

  /* SEND MESSAGE */
  socket.on("send_message", async (data) => {
    const saved = await Message.create(data);

    io.to(data.roomId).emit("receive_message", saved);
  });

  /* TYPING INDICATOR */
  socket.on("typing", (data) => {
    socket.to(data.roomId).emit("user_typing", data);
  });

  /* READ RECEIPTS */
  socket.on("message_seen", async ({ messageId, roomId }) => {

    await Message.findByIdAndUpdate(messageId, { seen: true });

    io.to(roomId).emit("update_seen_status", messageId);
  });

  /* DISCONNECT */
  socket.on("disconnect", async () => {

    console.log("Socket Disconnected:", socket.id);

    onlineUsers.delete(socket.id);

    const uniqueUserIds = [...new Set(onlineUsers.values())];

    const users = await User.find(
      { _id: { $in: uniqueUserIds } },
      "_id username"
    );

    io.emit("online_users", users);
  });

});

/* ---------------- START SERVER ---------------- */

server.listen(5000, () =>
  console.log("Server running on 5000")
);