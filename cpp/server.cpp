#include <boost/asio.hpp>
#include <boost/asio/ssl.hpp>
#include <boost/beast.hpp>
#include <boost/beast/ssl.hpp>
#include <boost/json.hpp>

#include <openssl/evp.h>
#include <openssl/pem.h>
#include <openssl/rand.h>
#include <openssl/ssl.h>
#include <openssl/x509.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <climits>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <memory>
#include <mutex>
#include <optional>
#include <sstream>
#include <string>
#include <string_view>
#include <stdexcept>
#include <thread>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace asio = boost::asio;
namespace beast = boost::beast;
namespace http = beast::http;
namespace websocket = beast::websocket;
namespace ssl = asio::ssl;
namespace json = boost::json;
using tcp = asio::ip::tcp;
using WebSocket = websocket::stream<tcp::socket>;
using Clock = std::chrono::steady_clock;

namespace {
constexpr std::string_view kProjectId = "elawamy-8d7e9";
constexpr std::string_view kGoogleCertHost = "www.googleapis.com";
constexpr std::string_view kGoogleCertPath = "/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
constexpr std::size_t kMaxMessageBytes = 64 * 1024;
constexpr std::size_t kMaxConnections = 250;
constexpr std::size_t kMaxConnectionsPerUser = 4;
constexpr std::size_t kMaxRoomMembers = 8;
constexpr std::size_t kMaxRoomsPerUser = 5;
constexpr std::size_t kMaxRooms = 500;

struct CertCache {
    std::mutex mutex;
    std::unordered_map<std::string, std::string> certificates;
    Clock::time_point expiresAt{};
};
CertCache gCertCache;

struct Client {
    std::shared_ptr<WebSocket> socket;
    std::string uid;
    std::mutex writeMutex;
    std::unordered_set<std::string> rooms;
    Clock::time_point rateWindow = Clock::now();
    unsigned int rateCount = 0;
    std::atomic<bool> closed{false};
};

struct Room {
    std::string ownerUid;
    std::unordered_set<std::string> members;
};

std::mutex gRegistryMutex;
std::atomic<std::size_t> gOpenSockets{0};
std::unordered_map<std::string, std::vector<std::shared_ptr<Client>>> gClients;
std::unordered_map<std::string, Room> gRooms;

std::string envString(const char* name, std::string fallback = {}) {
    const char* value = std::getenv(name);
    if (value == nullptr || *value == '\0') return fallback;
    return value;
}

bool envFlag(const char* name, bool fallback = false) {
    const char* value = std::getenv(name);
    if (value == nullptr || *value == '\0') return fallback;
    const std::string normalized(value);
    return normalized == "1" || normalized == "true" || normalized == "TRUE" || normalized == "yes";
}

std::string trim(std::string value) {
    const auto first = value.find_first_not_of(" \t\r\n");
    if (first == std::string::npos) return {};
    const auto last = value.find_last_not_of(" \t\r\n");
    return value.substr(first, last - first + 1);
}

std::vector<std::string> splitCsv(const std::string& input) {
    std::vector<std::string> values;
    std::stringstream stream(input);
    std::string value;
    while (std::getline(stream, value, ',')) {
        value = trim(std::move(value));
        if (!value.empty()) values.push_back(std::move(value));
    }
    return values;
}

bool allowedOrigin(const http::request<http::string_body>& request) {
    const auto it = request.find(http::field::origin);
    if (it == request.end()) return envFlag("ELAWAMY_ALLOW_NO_ORIGIN", false);
    const std::string origin(it->value());
    const auto allowed = splitCsv(envString("ELAWAMY_ALLOWED_ORIGINS", "https://elawamy-8d7e9.web.app"));
    return std::find(allowed.begin(), allowed.end(), origin) != allowed.end();
}

std::string base64UrlDecode(std::string input) {
    std::replace(input.begin(), input.end(), '-', '+');
    std::replace(input.begin(), input.end(), '_', '/');
    while (input.size() % 4 != 0) input.push_back('=');
    std::string output((input.size() * 3) / 4, '\0');
    const int decoded = EVP_DecodeBlock(
        reinterpret_cast<unsigned char*>(output.data()),
        reinterpret_cast<const unsigned char*>(input.data()),
        static_cast<int>(input.size()));
    if (decoded < 0) throw std::runtime_error("Invalid base64url value");
    std::size_t padding = 0;
    if (!input.empty() && input.back() == '=') ++padding;
    if (input.size() > 1 && input[input.size() - 2] == '=') ++padding;
    output.resize(static_cast<std::size_t>(decoded) - padding);
    return output;
}

std::string fetchGoogleCertificates() {
    asio::io_context context;
    ssl::context tls(ssl::context::tls_client);
    tls.set_default_verify_paths();
    beast::ssl_stream<beast::tcp_stream> stream(context, tls);
    stream.set_verify_mode(ssl::verify_peer);
    stream.set_verify_callback(ssl::host_name_verification(std::string(kGoogleCertHost)));
    if (!SSL_set_tlsext_host_name(stream.native_handle(), std::string(kGoogleCertHost).c_str())) {
        throw std::runtime_error("Could not set certificate host name");
    }

    tcp::resolver resolver(context);
    const auto endpoints = resolver.resolve(std::string(kGoogleCertHost), "443");
    beast::get_lowest_layer(stream).expires_after(std::chrono::seconds(10));
    beast::get_lowest_layer(stream).connect(endpoints);
    stream.handshake(ssl::stream_base::client);

    http::request<http::empty_body> request{http::verb::get, std::string(kGoogleCertPath), 11};
    request.set(http::field::host, std::string(kGoogleCertHost));
    request.set(http::field::user_agent, "Elawamy-Realtime/1.0");
    http::write(stream, request);

    beast::flat_buffer buffer;
    http::response<http::string_body> response;
    beast::get_lowest_layer(stream).expires_after(std::chrono::seconds(10));
    http::read(stream, buffer, response);
    beast::error_code shutdownError;
    stream.shutdown(shutdownError);

    if (response.result() != http::status::ok) {
        throw std::runtime_error("Google certificate endpoint returned HTTP " + std::to_string(response.result_int()));
    }
    return response.body();
}

std::unordered_map<std::string, std::string> getGoogleCertificates() {
    {
        std::lock_guard lock(gCertCache.mutex);
        if (!gCertCache.certificates.empty() && Clock::now() < gCertCache.expiresAt) {
            return gCertCache.certificates;
        }
    }

    const auto body = fetchGoogleCertificates();
    const auto parsed = json::parse(body);
    if (!parsed.is_object()) throw std::runtime_error("Unexpected Google certificate response");
    std::unordered_map<std::string, std::string> fresh;
    for (const auto& item : parsed.as_object()) {
        if (item.value().is_string()) fresh.emplace(std::string(item.key()), std::string(item.value().as_string()));
    }
    if (fresh.empty()) throw std::runtime_error("Google certificate response was empty");

    {
        std::lock_guard lock(gCertCache.mutex);
        gCertCache.certificates = fresh;
        gCertCache.expiresAt = Clock::now() + std::chrono::minutes(50);
    }
    return fresh;
}

std::string jsonString(const json::object& object, std::string_view key) {
    const auto* value = object.if_contains(key);
    if (value == nullptr || !value->is_string()) return {};
    return std::string(value->as_string());
}

std::optional<std::int64_t> jsonInteger(const json::object& object, std::string_view key) {
    const auto* value = object.if_contains(key);
    if (value == nullptr) return std::nullopt;
    if (value->is_int64()) return value->as_int64();
    if (value->is_uint64()) {
        const auto number = value->as_uint64();
        if (number <= static_cast<std::uint64_t>(INT64_MAX)) return static_cast<std::int64_t>(number);
    }
    return std::nullopt;
}

bool verifyJwtSignature(const std::string& signedData, const std::string& signature, const std::string& certificatePem) {
    BIO* bio = BIO_new_mem_buf(certificatePem.data(), static_cast<int>(certificatePem.size()));
    if (bio == nullptr) return false;
    X509* certificate = PEM_read_bio_X509(bio, nullptr, nullptr, nullptr);
    BIO_free(bio);
    if (certificate == nullptr) return false;
    EVP_PKEY* publicKey = X509_get_pubkey(certificate);
    X509_free(certificate);
    if (publicKey == nullptr) return false;

    EVP_MD_CTX* context = EVP_MD_CTX_new();
    if (context == nullptr) {
        EVP_PKEY_free(publicKey);
        return false;
    }
    const bool valid = EVP_DigestVerifyInit(context, nullptr, EVP_sha256(), nullptr, publicKey) == 1
        && EVP_DigestVerify(context,
            reinterpret_cast<const unsigned char*>(signature.data()), signature.size(),
            reinterpret_cast<const unsigned char*>(signedData.data()), signedData.size()) == 1;
    EVP_MD_CTX_free(context);
    EVP_PKEY_free(publicKey);
    return valid;
}

std::optional<std::string> verifyFirebaseIdToken(const std::string& token) {
    try {
        if (token.empty() || token.size() > 12 * 1024) return std::nullopt;
        const auto firstDot = token.find('.');
        const auto secondDot = firstDot == std::string::npos ? std::string::npos : token.find('.', firstDot + 1);
        if (firstDot == std::string::npos || secondDot == std::string::npos || token.find('.', secondDot + 1) != std::string::npos) return std::nullopt;

        const std::string headerJson = base64UrlDecode(token.substr(0, firstDot));
        const std::string payloadJson = base64UrlDecode(token.substr(firstDot + 1, secondDot - firstDot - 1));
        const std::string signature = base64UrlDecode(token.substr(secondDot + 1));
        const auto headerValue = json::parse(headerJson);
        const auto payloadValue = json::parse(payloadJson);
        if (!headerValue.is_object() || !payloadValue.is_object()) return std::nullopt;
        const auto& header = headerValue.as_object();
        const auto& claims = payloadValue.as_object();

        if (jsonString(header, "alg") != "RS256") return std::nullopt;
        const std::string kid = jsonString(header, "kid");
        const std::string uid = jsonString(claims, "sub");
        const std::string audience = jsonString(claims, "aud");
        const std::string issuer = jsonString(claims, "iss");
        const auto expiration = jsonInteger(claims, "exp");
        const auto issuedAt = jsonInteger(claims, "iat");
        const auto authTime = jsonInteger(claims, "auth_time");
        if (kid.empty() || uid.empty() || uid.size() > 128 || audience != kProjectId
            || issuer != "https://securetoken.google.com/" + std::string(kProjectId)
            || !expiration || !issuedAt || !authTime) return std::nullopt;

        const auto now = std::chrono::duration_cast<std::chrono::seconds>(
            std::chrono::system_clock::now().time_since_epoch()).count();
        if (*expiration <= now || *issuedAt > now + 300 || *authTime > now + 300
            || *expiration - *issuedAt > 3900 || *authTime > *issuedAt) return std::nullopt;

        const auto certificates = getGoogleCertificates();
        const auto cert = certificates.find(kid);
        if (cert == certificates.end()) return std::nullopt;
        const std::string signedData = token.substr(0, secondDot);
        if (!verifyJwtSignature(signedData, signature, cert->second)) return std::nullopt;
        return uid;
    } catch (const std::exception& error) {
        std::cerr << "Firebase token verification failed: " << error.what() << '\n';
        return std::nullopt;
    }
}

json::object event(std::string_view type) {
    json::object result;
    result["type"] = type;
    return result;
}

void sendJson(const std::shared_ptr<Client>& client, const json::value& value) {
    if (!client || client->closed.load()) return;
    const std::string payload = json::serialize(value);
    std::lock_guard lock(client->writeMutex);
    if (client->closed.load()) return;
    beast::error_code error;
    client->socket->text(true);
    client->socket->write(asio::buffer(payload), error);
    if (error) client->closed.store(true);
}

std::size_t uniqueOnlineCountLocked() {
    return static_cast<std::size_t>(std::count_if(gClients.begin(), gClients.end(), [](const auto& entry) {
        return !entry.second.empty();
    }));
}

void broadcastPresenceCount() {
    std::vector<std::shared_ptr<Client>> clients;
    std::size_t count = 0;
    {
        std::lock_guard lock(gRegistryMutex);
        count = uniqueOnlineCountLocked();
        for (const auto& [uid, entries] : gClients) {
            (void)uid;
            for (const auto& client : entries) clients.push_back(client);
        }
    }
    auto update = event("presence:count");
    update["count"] = count;
    for (const auto& client : clients) sendJson(client, update);
}

bool registerClient(const std::shared_ptr<Client>& client) {
    std::lock_guard lock(gRegistryMutex);
    std::size_t connections = 0;
    for (const auto& [uid, entries] : gClients) {
        (void)uid;
        connections += entries.size();
    }
    if (connections >= kMaxConnections) return false;
    auto& entries = gClients[client->uid];
    if (entries.size() >= kMaxConnectionsPerUser) return false;
    for (const auto& existing : entries) {
        client->rooms.insert(existing->rooms.begin(), existing->rooms.end());
    }
    entries.push_back(client);
    return true;
}

std::shared_ptr<Client> findOnlineClient(const std::string& uid) {
    std::lock_guard lock(gRegistryMutex);
    const auto found = gClients.find(uid);
    if (found == gClients.end()) return {};
    for (const auto& client : found->second) {
        if (!client->closed.load()) return client;
    }
    return {};
}

std::string createRoomId() {
    unsigned char bytes[16]{};
    if (RAND_bytes(bytes, sizeof(bytes)) != 1) throw std::runtime_error("Could not generate a secure room ID");
    static constexpr char digits[] = "0123456789abcdef";
    std::string result;
    result.reserve(32);
    for (const auto byte : bytes) {
        result.push_back(digits[(byte >> 4U) & 0x0fU]);
        result.push_back(digits[byte & 0x0fU]);
    }
    return result;
}

bool validRoomId(const std::string& roomId) {
    if (roomId.size() != 32) return false;
    return std::all_of(roomId.begin(), roomId.end(), [](unsigned char ch) {
        return (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f');
    });
}

json::array roomMemberList(const Room& room) {
    json::array result;
    std::vector<std::string> members(room.members.begin(), room.members.end());
    std::sort(members.begin(), members.end());
    for (const auto& uid : members) result.emplace_back(uid);
    return result;
}

void broadcastToRoom(const std::string& roomId, const json::value& message, const std::string& exceptUid = {}) {
    std::vector<std::shared_ptr<Client>> recipients;
    {
        std::lock_guard lock(gRegistryMutex);
        const auto room = gRooms.find(roomId);
        if (room == gRooms.end()) return;
        for (const auto& uid : room->second.members) {
            if (!exceptUid.empty() && uid == exceptUid) continue;
            const auto found = gClients.find(uid);
            if (found != gClients.end()) {
                for (const auto& client : found->second) recipients.push_back(client);
            }
        }
    }
    for (const auto& recipient : recipients) sendJson(recipient, message);
}

bool allowEventRate(const std::shared_ptr<Client>& client) {
    const auto now = Clock::now();
    if (now - client->rateWindow >= std::chrono::seconds(1)) {
        client->rateWindow = now;
        client->rateCount = 0;
    }
    ++client->rateCount;
    return client->rateCount <= 60;
}

void handleMessage(const std::shared_ptr<Client>& client, const json::object& message) {
    const std::string type = jsonString(message, "type");
    if (type == "ping") {
        auto response = event("pong");
        response["serverTime"] = std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::system_clock::now().time_since_epoch()).count();
        sendJson(client, response);
        return;
    }
    if (type == "presence:get") {
        std::size_t count = 0;
        {
            std::lock_guard lock(gRegistryMutex);
            count = uniqueOnlineCountLocked();
        }
        auto response = event("presence:count");
        response["count"] = count;
        sendJson(client, response);
        return;
    }
    if (type == "signal") {
        const std::string targetUid = jsonString(message, "to");
        const auto* signal = message.if_contains("signal");
        if (targetUid.empty() || targetUid.size() > 128 || targetUid == client->uid || signal == nullptr || !signal->is_object()) {
            auto error = event("signal:error");
            error["reason"] = "INVALID_SIGNAL";
            sendJson(client, error);
            return;
        }
        const auto& signalObject = signal->as_object();
        const std::string kind = jsonString(signalObject, "kind");
        const auto* payload = signalObject.if_contains("payload");
        if ((kind != "offer" && kind != "answer" && kind != "ice" && kind != "hangup")
            || payload == nullptr || (!payload->is_object() && !payload->is_null())) {
            auto error = event("signal:error");
            error["reason"] = "INVALID_SIGNAL_PAYLOAD";
            sendJson(client, error);
            return;
        }
        auto recipient = findOnlineClient(targetUid);
        if (!recipient) {
            auto error = event("signal:error");
            error["reason"] = "USER_OFFLINE";
            sendJson(client, error);
            return;
        }
        auto forwarded = event("signal");
        forwarded["from"] = client->uid;
        forwarded["signal"] = *signal;
        sendJson(recipient, forwarded);
        auto accepted = event("signal:sent");
        accepted["to"] = targetUid;
        sendJson(client, accepted);
        return;
    }
    if (type == "room:create") {
        std::string roomId;
        std::string failureReason;
        {
            std::lock_guard lock(gRegistryMutex);
            if (client->rooms.size() >= kMaxRoomsPerUser) {
                failureReason = "ROOM_LIMIT_REACHED";
            } else if (gRooms.size() >= kMaxRooms) {
                failureReason = "SERVER_ROOM_LIMIT_REACHED";
            } else {
                do {
                    roomId = createRoomId();
                } while (gRooms.contains(roomId));
                Room room;
                room.ownerUid = client->uid;
                room.members.insert(client->uid);
                gRooms.emplace(roomId, std::move(room));
                const auto sessions = gClients.find(client->uid);
                if (sessions != gClients.end()) {
                    for (const auto& session : sessions->second) session->rooms.insert(roomId);
                }
            }
        }
        if (!failureReason.empty()) {
            auto error = event("room:error");
            error["reason"] = failureReason;
            sendJson(client, error);
            return;
        }
        auto created = event("room:created");
        created["roomId"] = roomId;
        created["members"] = json::array{client->uid};
        sendJson(client, created);
        return;
    }
    if (type == "room:join") {
        const std::string roomId = jsonString(message, "roomId");
        if (!validRoomId(roomId)) {
            auto error = event("room:error");
            error["reason"] = "INVALID_ROOM_ID";
            sendJson(client, error);
            return;
        }
        json::array members;
        bool joined = false;
        {
            std::lock_guard lock(gRegistryMutex);
            auto room = gRooms.find(roomId);
            if (room != gRooms.end()
                && (room->second.members.contains(client->uid) || room->second.members.size() < kMaxRoomMembers)
                && (client->rooms.contains(roomId) || client->rooms.size() < kMaxRoomsPerUser)) {
                room->second.members.insert(client->uid);
                const auto sessions = gClients.find(client->uid);
                if (sessions != gClients.end()) {
                    for (const auto& session : sessions->second) session->rooms.insert(roomId);
                }
                members = roomMemberList(room->second);
                joined = true;
            }
        }
        if (!joined) {
            auto error = event("room:error");
            error["reason"] = "ROOM_NOT_FOUND_OR_FULL";
            sendJson(client, error);
            return;
        }
        auto update = event("room:members");
        update["roomId"] = roomId;
        update["members"] = members;
        broadcastToRoom(roomId, update);
        return;
    }
    if (type == "room:leave") {
        const std::string roomId = jsonString(message, "roomId");
        json::array members;
        bool existed = false;
        {
            std::lock_guard lock(gRegistryMutex);
            const auto room = gRooms.find(roomId);
            if (room != gRooms.end()) {
                room->second.members.erase(client->uid);
                const auto sessions = gClients.find(client->uid);
                if (sessions != gClients.end()) {
                    for (const auto& session : sessions->second) session->rooms.erase(roomId);
                }
                existed = true;
                if (room->second.members.empty()) {
                    gRooms.erase(room);
                } else {
                    members = roomMemberList(room->second);
                }
            }
        }
        if (existed) {
            auto update = event("room:members");
            update["roomId"] = roomId;
            update["members"] = members;
            broadcastToRoom(roomId, update);
        }
        return;
    }
    if (type == "room:signal") {
        const std::string roomId = jsonString(message, "roomId");
        const auto* signal = message.if_contains("signal");
        if (!validRoomId(roomId) || signal == nullptr || !signal->is_object()) {
            auto error = event("room:error");
            error["reason"] = "INVALID_ROOM_SIGNAL";
            sendJson(client, error);
            return;
        }
        const auto& signalObject = signal->as_object();
        const std::string kind = jsonString(signalObject, "kind");
        const auto* payload = signalObject.if_contains("payload");
        if ((kind != "offer" && kind != "answer" && kind != "ice" && kind != "hangup")
            || payload == nullptr || (!payload->is_object() && !payload->is_null())) {
            auto error = event("room:error");
            error["reason"] = "INVALID_ROOM_SIGNAL_PAYLOAD";
            sendJson(client, error);
            return;
        }
        bool isMember = false;
        {
            std::lock_guard lock(gRegistryMutex);
            const auto room = gRooms.find(roomId);
            isMember = room != gRooms.end() && room->second.members.contains(client->uid);
        }
        if (!isMember) {
            auto error = event("room:error");
            error["reason"] = "NOT_A_ROOM_MEMBER";
            sendJson(client, error);
            return;
        }
        auto forwarded = event("room:signal");
        forwarded["roomId"] = roomId;
        forwarded["from"] = client->uid;
        forwarded["signal"] = *signal;
        broadcastToRoom(roomId, forwarded, client->uid);
        return;
    }

    auto error = event("error");
    error["reason"] = "UNKNOWN_EVENT";
    sendJson(client, error);
}

void removeClient(const std::shared_ptr<Client>& client) {
    std::vector<std::pair<std::string, json::array>> roomUpdates;
    bool lastConnectionForUser = false;
    {
        std::lock_guard lock(gRegistryMutex);
        const auto found = gClients.find(client->uid);
        if (found != gClients.end()) {
            auto& entries = found->second;
            entries.erase(std::remove(entries.begin(), entries.end(), client), entries.end());
            if (entries.empty()) {
                gClients.erase(found);
                lastConnectionForUser = true;
            }
        }
        if (lastConnectionForUser) {
            for (const auto& roomId : client->rooms) {
                const auto room = gRooms.find(roomId);
                if (room == gRooms.end()) continue;
                room->second.members.erase(client->uid);
                if (room->second.members.empty()) {
                    gRooms.erase(room);
                } else {
                    roomUpdates.emplace_back(roomId, roomMemberList(room->second));
                }
            }
        }
        client->rooms.clear();
    }
    client->closed.store(true);
    for (const auto& [roomId, members] : roomUpdates) {
        auto update = event("room:members");
        update["roomId"] = roomId;
        update["members"] = members;
        broadcastToRoom(roomId, update);
    }
    broadcastPresenceCount();
}

void rejectHttp(tcp::socket& socket, http::status status, std::string message) {
    http::response<http::string_body> response{status, 11};
    response.set(http::field::content_type, "application/json; charset=utf-8");
    response.set(http::field::cache_control, "no-store");
    response.body() = json::serialize(json::object{{"error", std::move(message)}});
    response.prepare_payload();
    beast::error_code error;
    http::write(socket, response, error);
}

void runWebSocket(tcp::socket socket, http::request<http::string_body> request) {
    auto websocketStream = std::make_shared<WebSocket>(std::move(socket));
    websocketStream->read_message_max(kMaxMessageBytes);
    auto timeout = websocket::stream_base::timeout::suggested(beast::role_type::server);
    timeout.idle_timeout = std::chrono::seconds(60);
    websocketStream->set_option(timeout);
    websocketStream->set_option(websocket::stream_base::decorator([](websocket::response_type& response) {
        response.set(http::field::server, "Elawamy-Realtime-Cpp");
    }));
    beast::error_code error;
    websocketStream->accept(request, error);
    if (error) return;

    beast::flat_buffer buffer;
    websocketStream->read(buffer, error);
    if (error || !websocketStream->got_text()) return;

    json::value authValue;
    try {
        authValue = json::parse(beast::buffers_to_string(buffer.data()));
    } catch (...) {
        websocketStream->close(websocket::close_code::policy_error, error);
        return;
    }
    buffer.consume(buffer.size());
    if (!authValue.is_object()) {
        websocketStream->close(websocket::close_code::policy_error, error);
        return;
    }
    const auto& authObject = authValue.as_object();
    if (jsonString(authObject, "type") != "auth") {
        websocketStream->close(websocket::close_code::policy_error, error);
        return;
    }
    const auto uid = verifyFirebaseIdToken(jsonString(authObject, "token"));
    if (!uid) {
        auto failure = event("auth:error");
        failure["reason"] = "INVALID_FIREBASE_TOKEN";
        const auto payload = json::serialize(failure);
        websocketStream->text(true);
        websocketStream->write(asio::buffer(payload), error);
        websocketStream->close(websocket::close_code::policy_error, error);
        return;
    }

    auto client = std::make_shared<Client>();
    client->socket = websocketStream;
    client->uid = *uid;
    if (!registerClient(client)) {
        auto failure = event("auth:error");
        failure["reason"] = "CONNECTION_LIMIT_REACHED";
        sendJson(client, failure);
        websocketStream->close(websocket::close_code::policy_error, error);
        return;
    }

    auto authenticated = event("auth:ok");
    authenticated["uid"] = client->uid;
    sendJson(client, authenticated);
    broadcastPresenceCount();

    while (!error && !client->closed.load()) {
        buffer.consume(buffer.size());
        websocketStream->read(buffer, error);
        if (error) break;
        if (!websocketStream->got_text()) continue;
        if (!allowEventRate(client)) {
            auto limited = event("error");
            limited["reason"] = "RATE_LIMITED";
            sendJson(client, limited);
            continue;
        }
        try {
            const auto value = json::parse(beast::buffers_to_string(buffer.data()));
            if (!value.is_object()) {
                auto invalid = event("error");
                invalid["reason"] = "INVALID_JSON_OBJECT";
                sendJson(client, invalid);
                continue;
            }
            handleMessage(client, value.as_object());
        } catch (const std::exception&) {
            auto invalid = event("error");
            invalid["reason"] = "INVALID_JSON";
            sendJson(client, invalid);
        }
    }
    removeClient(client);
}

void doSession(tcp::socket socket) {
    beast::error_code error;
    beast::flat_buffer buffer;
    http::request_parser<http::string_body> parser;
    parser.body_limit(4096);
    http::read(socket, buffer, parser, error);
    if (error) return;
    auto request = parser.release();

    const std::string target(request.target());
    if (websocket::is_upgrade(request)) {
        if (target != "/ws") {
            rejectHttp(socket, http::status::not_found, "Not found");
            return;
        }
        if (!allowedOrigin(request)) {
            rejectHttp(socket, http::status::forbidden, "Origin is not allowed");
            return;
        }
        runWebSocket(std::move(socket), std::move(request));
        return;
    }

    if (request.method() == http::verb::get && (target == "/health" || target == "/")) {
        http::response<http::string_body> response{http::status::ok, request.version()};
        response.set(http::field::content_type, "application/json; charset=utf-8");
        response.set(http::field::cache_control, "no-store");
        response.set(http::field::server, "Elawamy-Realtime-Cpp");
        response.body() = json::serialize(json::object{
            {"ok", true}, {"service", "elawamy-realtime-cpp"}, {"websocket", "/ws"}
        });
        response.keep_alive(false);
        response.prepare_payload();
        http::write(socket, response, error);
        socket.shutdown(tcp::socket::shutdown_both, error);
        return;
    }
    rejectHttp(socket, http::status::not_found, "Not found");
}

} // namespace

int main() {
    try {
        const std::string portValue = envString("PORT", "10000");
        const unsigned long portNumber = std::stoul(portValue);
        if (portNumber == 0 || portNumber > 65535) throw std::runtime_error("PORT must be between 1 and 65535");

        asio::io_context context{1};
        tcp::acceptor acceptor(context);
        const tcp::endpoint endpoint{asio::ip::make_address("0.0.0.0"), static_cast<unsigned short>(portNumber)};
        acceptor.open(endpoint.protocol());
        acceptor.set_option(asio::socket_base::reuse_address(true));
        acceptor.bind(endpoint);
        acceptor.listen(asio::socket_base::max_listen_connections);
        std::cout << "Elawamy C++ realtime server listening on 0.0.0.0:" << portNumber << std::endl;

        for (;;) {
            tcp::socket socket(context);
            acceptor.accept(socket);
            const auto active = gOpenSockets.fetch_add(1);
            if (active >= kMaxConnections + 50) {
                gOpenSockets.fetch_sub(1);
                beast::error_code closeError;
                socket.close(closeError);
                continue;
            }
            try {
                std::thread([socket = std::move(socket)]() mutable {
                    try {
                        doSession(std::move(socket));
                    } catch (const std::exception& error) {
                        std::cerr << "Realtime client session failed: " << error.what() << '\n';
                    }
                    gOpenSockets.fetch_sub(1);
                }).detach();
            } catch (...) {
                gOpenSockets.fetch_sub(1);
                throw;
            }
        }
    } catch (const std::exception& error) {
        std::cerr << "Fatal server error: " << error.what() << std::endl;
        return 1;
    }
}
