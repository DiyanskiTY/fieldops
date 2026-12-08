# R8 rules for the release build. The libraries ship their own (kotlinx.serialization, Retrofit,
# OkHttp, Room, Hilt, WorkManager, Firebase); add a rule here only for a class a test or the
# release on a phone shows R8 removed or renamed while the app needs it.
