import { CHANNELS, connectRedis, redis } from "@repo/redis/client";

type DeliverLocal = (roomId: string, payload: object) => void;
// commands for the servers themselves (e.g. "share_revoked"), not room traffic
type ControlMessage = { type: string; roomId: string };
type ControlHandler = (msg: ControlMessage) => void;

export class RoomBroadcaster {
  private publisher = redis;
  private subscriber = redis.duplicate(); // SUBSCRIBE mode can't PUBLISH, so it needs its own
  private deliverLocal: DeliverLocal;
  private onControl: ControlHandler;

  constructor(deliverLocal: DeliverLocal, onControl: ControlHandler) {
    this.deliverLocal = deliverLocal;
    this.onControl = onControl;
    this.subscriber.on("error", (err) =>
      console.error("Redis subscriber error:", err)
    );
  }

  async start() {
    await connectRedis();
    await this.subscriber.connect();
    await this.subscriber.subscribe(CHANNELS.broadcast, this.handleMessage);
    // one subscriber connection can listen to several channels
    await this.subscriber.subscribe(CHANNELS.control, this.handleControl);
  }

  publish = async (roomId: string, payload: object) => {
    try {
      await this.publisher.publish(
        CHANNELS.broadcast,
        JSON.stringify({ roomId, payload })
      );
    } catch (err) {
      console.error("Redis publish failed, broadcasting locally only:", err);
      this.deliverLocal(roomId, payload);
    }
  };

  private handleMessage = (raw: string) => {
    try {
      const { roomId, payload } = JSON.parse(raw);
      this.deliverLocal(roomId, payload);
    } catch (err) {
      console.error("Bad message on Redis channel:", err);
    }
  };

  private handleControl = (raw: string) => {
    try {
      this.onControl(JSON.parse(raw));
    } catch (err) {
      console.error("Bad message on control channel:", err);
    }
  };

  async close() {
    await Promise.allSettled([this.publisher.close(), this.subscriber.close()]);
  }
}
