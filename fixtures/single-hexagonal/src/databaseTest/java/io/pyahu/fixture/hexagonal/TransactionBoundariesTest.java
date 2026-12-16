package io.pyahu.fixture.hexagonal;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.cache.concurrent.ConcurrentMapCache;
import org.springframework.cache.transaction.TransactionAwareCacheDecorator;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class TransactionBoundariesTest {
    @Container
    static final PostgreSQLContainer postgres =
            new PostgreSQLContainer(DockerImageName.parse(System.getProperty("postgres.image")));

    private static JdbcTemplate jdbc;
    private static TransactionTemplate transaction;

    @BeforeAll
    static void connect() {
        var source = new DriverManagerDataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
        jdbc = new JdbcTemplate(source);
        transaction = new TransactionTemplate(new DataSourceTransactionManager(source));
    }

    @Test
    void orderAndOutboxCommitOrRollBackTogether() {
        jdbc.execute("CREATE TABLE orders (id integer primary key)");
        jdbc.execute("CREATE TABLE outbox (order_id integer references orders)");
        for (int id : new int[] {1, 2}) {
            transaction.executeWithoutResult(status -> {
                jdbc.update("INSERT INTO orders VALUES (?)", id);
                jdbc.update("INSERT INTO outbox VALUES (?)", id);
                if (id == 1) {
                    status.setRollbackOnly();
                }
            });
        }
        assertThat(jdbc.queryForList("SELECT id FROM orders", Integer.class)).containsExactly(2);
        assertThat(jdbc.queryForList("SELECT order_id FROM outbox", Integer.class))
                .containsExactly(2);
    }

    @Test
    void redeliveryAppliesTheCreditOnceEvenAfterARollback() {
        jdbc.execute("CREATE TABLE processed (message_id integer primary key)");
        jdbc.execute("CREATE TABLE account (balance integer not null)");
        jdbc.update("INSERT INTO account VALUES (0)");

        transaction.executeWithoutResult(status -> {
            credit(42);
            status.setRollbackOnly();
        });
        assertThat(jdbc.queryForObject("SELECT balance FROM account", Integer.class))
                .isZero();
        transaction.executeWithoutResult(status -> credit(42));
        transaction.executeWithoutResult(status -> credit(42));
        assertThat(jdbc.queryForObject("SELECT balance FROM account", Integer.class))
                .isEqualTo(10);
    }

    private void credit(int messageId) {
        if (jdbc.update("INSERT INTO processed VALUES (?) ON CONFLICT DO NOTHING", messageId) == 1) {
            jdbc.update("UPDATE account SET balance = balance + 10");
        }
    }

    @Test
    void evictionWaitsForCommitAndIsDiscardedOnRollback() {
        var cache = new TransactionAwareCacheDecorator(new ConcurrentMapCache("products"));
        cache.put(42, "original");
        transaction.executeWithoutResult(status -> {
            cache.evict(42);
            status.setRollbackOnly();
        });
        assertThat(cache.get(42, String.class)).isEqualTo("original");
        transaction.executeWithoutResult(status -> {
            cache.evict(42);
            assertThat(cache.get(42, String.class)).isEqualTo("original");
        });
        assertThat(cache.get(42)).isNull();
    }
}
