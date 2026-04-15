import dotenv from "dotenv";
import { config } from "./config";
import { Server } from "socket.io";
import { Application } from "express";
import { Server as HttpServer } from "http";

dotenv.config();

interface User {
  userId: string;
  socketId: string;
}

let users: User[] = [];

const addUser = (userId: string, socketId: string): void => {
  if (!users.some((user) => user.userId === userId && user.socketId === socketId)) {
    users.push({ userId, socketId });
  }
};

const removeUser = (socketId: string): void => {
  users = users.filter((user) => user.socketId !== socketId);
};

const getUsersById = (userId: string): User[] => {
  return users.filter((user) => user.userId === userId);
};

const supportRoom = (ticketId: string) => `support:ticket:${ticketId}`;

export const configureSocket = async (
  httpServer: HttpServer,
  app: Application,
): Promise<void> => {
  const io = new Server(httpServer, {
    cors: {
      origin: config.frontendUrl,
      methods: ["GET", "POST"],
    },
  });

  app.set("socketio", io);

  io.on("connection", (socket: any) => {
    console.log("A user connected:", socket.id);

    const registerUser = (userId: string) => {
      if (!userId) {
        console.log("Invalid userId on addUser event");
        return;
      }
      addUser(userId, socket.id);
      io.emit("getUsers", users);
    };

    socket.on("addUser", (userId: string) => {
      registerUser(userId);
    });

    socket.on("register-user", (userId: string) => {
      registerUser(userId);
    });

    socket.on("join-ticket-room", ({ ticketId }: { ticketId: string }) => {
      if (!ticketId) return;
      socket.join(supportRoom(ticketId));
    });

    socket.on("leave-ticket-room", ({ ticketId }: { ticketId: string }) => {
      if (!ticketId) return;
      socket.leave(supportRoom(ticketId));
    });

    socket.on(
      "sendMessage",
      ({
        senderId,
        receiverId,
        text,
        chatFile,
      }: {
        senderId: string;
        receiverId: string;
        text?: string;
        chatFile?: string;
      }) => {
        const targetUsers = getUsersById(receiverId);
        if (targetUsers.length) {
          targetUsers.forEach((user) => {
            io.to(user.socketId).emit("getMessage", {
              senderId,
              chatFile: chatFile || null,
              text: text || "",
            });
          });
        } else {
          console.log(`User ${receiverId} not connected, message not sent`);
        }
      },
    );

    socket.on(
      "support:new-message",
      ({
        ticketId,
        message,
      }: {
        ticketId: string;
        message: any;
      }) => {
        if (!ticketId || !message) return;
        io.to(supportRoom(ticketId)).emit("support:new-message", message);
      },
    );

    socket.on(
      "markAsRead",
      ({ senderId, receiverId }: { senderId: string; receiverId: string }) => {
        const senderSockets = getUsersById(senderId);
        if (senderSockets.length) {
          senderSockets.forEach((user) => {
            io.to(user.socketId).emit("messagesRead", { receiverId });
          });
        } else {
          console.log(
            `User ${senderId} not connected, cannot mark messages as read`,
          );
        }
      },
    );

    socket.on("typing", (receiverId: string, senderId: string) => {
      const targetUsers = getUsersById(receiverId);
      if (targetUsers.length) {
        targetUsers.forEach((user) => {
          io.to(user.socketId).emit("user-typing", senderId);
        });
      } else {
        console.log(
          `User ${receiverId} not connected, typing status not sent`,
        );
      }
    });

    socket.on("disconnect", () => {
      console.log("User disconnected:", socket.id);
      removeUser(socket.id);
      io.emit("getUsers", users);
    });
  });

  io.on("error", (error: Error) => {
    console.log("Socket.IO error:", error);
  });
};
