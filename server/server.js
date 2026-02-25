/* ---------------- SOCKET SERVER ---------------- */

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: [
      "http://localhost:3000",
      "https://poetic-muffin-e550c2.netlify.app"
    ],
    methods: ["GET", "POST"],
    credentials: true
  }
});

const onlineUsers = new Map();
const PAGE_SIZE = 20;

io.on("connection", (socket) => {

  console.log("Socket Connected:", socket.id);

  socket.on("user_online", async (userId) => {
    onlineUsers.set(socket.id, userId);

    const uniqueUserIds = [...new Set(onlineUsers.values())];

    const users = await User.find(
      { _id: { $in: uniqueUserIds } },
      "_id username"
    );

    io.emit("online_users", users);
  });

  socket.on("join_room", async (roomId) => {
    socket.join(roomId);

    const history = await Message.find({ roomId })
      .sort({ createdAt: -1 })
      .limit(PAGE_SIZE);

    socket.emit("chat_history", history.reverse());
  });

  socket.on("load_older_messages", async ({ roomId, oldestMessageDate }) => {
    const older = await Message.find({
      roomId,
      createdAt: { $lt: new Date(oldestMessageDate) }
    })
      .sort({ createdAt: -1 })
      .limit(PAGE_SIZE);

    socket.emit("older_messages", older.reverse());
  });

  socket.on("send_message", async (data) => {
    const saved = await Message.create(data);
    io.to(data.roomId).emit("receive_message", saved);
  });

  socket.on("typing", (data) => {
    socket.to(data.roomId).emit("user_typing", data);
  });

  socket.on("message_seen", async ({ messageId, roomId }) => {
    await Message.findByIdAndUpdate(messageId, { seen: true });
    io.to(roomId).emit("update_seen_status", messageId);
  });

  socket.on("disconnect", async () => {
    onlineUsers.delete(socket.id);

    const uniqueUserIds = [...new Set(onlineUsers.values())];

    const users = await User.find(
      { _id: { $in: uniqueUserIds } },
      "_id username"
    );

    io.emit("online_users", users);
  });
});