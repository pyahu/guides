import Service from '@example/platform-ui/service';

export default function Page() {
  return <Service name="[[name]]" protocol="[[#grpc]]gRPC[[/grpc]][[^grpc]]REST[[/grpc]]" />;
}
