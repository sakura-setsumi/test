import com.sun.net.httpserver.*;
import java.net.InetSocketAddress;
import java.nio.file.*;
import java.util.concurrent.Executors;
import static java.nio.charset.StandardCharsets.UTF_8;

public class Studio {
    static void send(HttpExchange x,int code,String type,byte[] data) throws java.io.IOException {
        x.getResponseHeaders().set("Content-Type",type+"; charset=utf-8");
        x.sendResponseHeaders(code,data.length);
        x.getResponseBody().write(data);
    }
    public static void main(String[] args)throws Exception {
        int port=Integer.parseInt(System.getenv().getOrDefault("PORT","8080"));
        var server=HttpServer.create(new InetSocketAddress(port),32);
        server.createContext("/",x->{
            try(x){
                String path=x.getRequestURI().getPath();
                if(path.equals("/")||path.equals("/index.html")||path.equals("/app.js")){
                    boolean js=path.equals("/app.js");
                    send(x,200,js?"text/javascript":"text/html",Files.readAllBytes(Path.of(js?"app.js":"index.html")));
                    return;
                }
                boolean create=path.equals("/api/videos");
                boolean query=path.matches("/api/videos/[a-zA-Z0-9_-]+(/download)?");
                int code=404;
                String message="路径不存在";
                if(create||query){
                    String method=create?"POST":"GET";
                    if(!method.equals(x.getRequestMethod())){
                        x.getResponseHeaders().set("Allow",method);
                        code=405;message="请求方法错误";
                    }else{
                        // 接入生成服务时在这里实现创建、查询和下载，契约见 README。
                        // 当前不接收素材，前端默认只做本地校验。
                        code=501;message="暂未接入视频模型，素材未保存。";
                    }
                }
                send(x,code,"application/json",("{\"message\":\""+message+"\"}").getBytes(UTF_8));
            }
        });
        server.setExecutor(Executors.newFixedThreadPool(8));
        server.start();
        System.out.println("http://localhost:"+port);
    }
}


