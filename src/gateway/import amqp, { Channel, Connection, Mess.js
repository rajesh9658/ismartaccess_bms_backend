import amqp, { Channel, Connection, Message } from 'amqplib';

const RABBITMQ_URL =
  process.env.RABBITMQ_URL ||
  'amqp://guest:guest@localhost:5672';

const EXCHANGE = 'amq.topic';
const ROUTING_KEY = 'event.logging';
const QUEUE = 'bms-event-listener';

let connection: Connection;
let channel: Channel;

async function startConsumer(): Promise<void> {
  try {
    console.log('Connecting to RabbitMQ...');

    connection = await amqp.connect(RABBITMQ_URL);

    connection.on('error', (err) => {
      console.error('RabbitMQ Connection Error:', err);
    });

    connection.on('close', () => {
      console.error('RabbitMQ Connection Closed');
    });

    channel = await connection.createChannel();

    // Process one message at a time
    await channel.prefetch(1);

    // Make sure exchange exists
    await channel.assertExchange(
      EXCHANGE,
      'topic',
      {
        durable: true,
      }
    );

    // Create our own queue
    await channel.assertQueue(
      QUEUE,
      {
        durable: true,
      }
    );

    // Bind queue to exchange
    await channel.bindQueue(
      QUEUE,
      EXCHANGE,
      ROUTING_KEY
    );

    console.log('================================');
    console.log('Exchange    :', EXCHANGE);
    console.log('Routing Key :', ROUTING_KEY);
    console.log('Queue       :', QUEUE);
    console.log('================================');

    await channel.consume(
      QUEUE,
      async (msg: Message | null) => {
        if (!msg) {
          return;
        }

        try {
          const content = msg.content.toString();

          console.log('\n');
          console.log('================================');
          console.log('MESSAGE RECEIVED');
          console.log('Exchange    :', msg.fields.exchange);
          console.log('Routing Key :', msg.fields.routingKey);
          console.log('Payload     :');
          console.log(content);
          console.log('================================');

          let payload: any;

          try {
            payload = JSON.parse(content);

            // Example fields
            console.log('Module ID :', payload.moduleId);
            console.log('Device ID :', payload.deviceId);
            console.log('Event     :', payload.eventName);

            // --------------------------------------------------
            // YOUR DATABASE SAVE CODE GOES HERE
            // --------------------------------------------------
            //
            // await EventLog.create(payload);
            //
            // --------------------------------------------------

          } catch (jsonError) {
            console.error(
              'JSON Parse Error:',
              jsonError
            );
          }

          // ACKNOWLEDGE MESSAGE
          channel.ack(msg);

        } catch (err) {
          console.error(
            'Message Processing Error:',
            err
          );

          // IMPORTANT:
          // Always ACK so message doesn't remain stuck
          channel.ack(msg);
        }
      },
      {
        noAck: false,
      }
    );

    console.log('Consumer Started Successfully');

  } catch (err) {
    console.error(
      'Failed to start consumer:',
      err
    );
  }
}

startConsumer();