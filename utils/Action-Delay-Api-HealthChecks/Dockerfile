# Build context is this project directory (see DockerfileContext in the csproj).

FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
ARG BUILD_CONFIGURATION=Release
WORKDIR /src
COPY ["Action-Delay-Api-HealthChecks.csproj", "."]
RUN dotnet restore "./Action-Delay-Api-HealthChecks.csproj"
COPY . .
RUN dotnet publish "./Action-Delay-Api-HealthChecks.csproj" -c $BUILD_CONFIGURATION -o /app/publish /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:11.0 AS final
WORKDIR /app

# The aspnet image sets ASPNETCORE_URLS=http://+:8080 and Kestrel's Listen() is additive, so leaving
# it set would publish the roster endpoint on every interface. There is no auth on it - loopback
# binding is the whole access control. Program.Main clears this too; belt and braces.
ENV ASPNETCORE_URLS=

COPY --from=build /app/publish .

# Must happen before the USER switch: /app is root-owned, so the app cannot create this itself, and
# without it every roster state save fails and each restart re-alerts for every down location.
RUN mkdir -p /app/state && chown -R $APP_UID:$APP_UID /app/state
VOLUME ["/app/state"]

USER $APP_UID
EXPOSE 5199

ENTRYPOINT ["dotnet", "Action-Delay-Api-HealthChecks.dll"]
